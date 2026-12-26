import { Router } from "express";
import mongoose from "mongoose";
import multer from "multer";
import QueueItem, { DONE_STATUSES, QUEUES } from "./queueItem.model.js";
import { announce, estimate, moveStep, nextOrder, reorder } from "./queue.service.js";
import Chat from "../inbox/chat.model.js";
import { isTooLargeToSend, tooLargeMessage } from "../settings/settings.service.js";
import { mediaTypeOf, RESOURCE_TYPE } from "./media.js";
import { getConnection } from "../whatsapp/whatsapp.service.js";
import { canUseAccount } from "../whatsapp/access.js";
import { isStorageReady, uploadBuffer, deleteAsset } from "../../services/storage.service.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { HttpError } from "../../utils/httpError.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } });
const SENT_PAGE = 50;

router.use(requireAuth, requirePermission("queue.manage"));

const param = (fn) => (req, res, next, value) => Promise.resolve().then(() => fn(req, value)).then(() => next(), next);

router.param(
  "accountId",
  param((req, accountId) => {
    if (!mongoose.isValidObjectId(accountId) || !canUseAccount(req.user, accountId)) throw new HttpError(404, "WhatsApp number not found");
    req.conn = getConnection(accountId);
  })
);
router.param(
  "itemId",
  param(async (req, itemId) => {
    if (!mongoose.isValidObjectId(itemId)) throw new HttpError(404, "Queue item not found");
    req.item = await QueueItem.findOne({ _id: itemId, accountId: req.conn.id });
    if (!req.item) throw new HttpError(404, "Queue item not found");
  })
);


// "2026-10-08T10:00" in IST (or a full ISO date) → Date; empty → null (as soon as possible)
function parseSendAt(value) {
  if (!value) return null;
  const text = String(value);
  const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : `${text}${text.length === 16 ? ":00" : ""}+05:30`);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, "Invalid send time");
  return date;
}

const TABS = {
  priority: { status: { $in: ["queued", "sending"] }, queue: "priority" },
  next: { status: { $in: ["queued", "sending"] }, queue: "next" },
  hold: { status: "queued", queue: "hold" },
  missed: { status: "missed" },
  sent: { status: { $in: DONE_STATUSES } },
  failed: { status: "failed" },
};

// One tab of the queue + the counts of all tabs. Waiting items come with their ETA.
router.get("/:accountId/items", async (req, res) => {
  const tab = TABS[req.query.tab] ? req.query.tab : "next";
  const accountId = req.conn.id;
  const query = { accountId, ...TABS[tab] };

  let items;
  let hasMore = false;
  if (tab === "sent") {
    if (req.query.before) query.sentAt = { $lt: new Date(String(req.query.before)) };
    items = await QueueItem.find(query).sort({ sentAt: -1 }).limit(SENT_PAGE);
    hasMore = items.length === SENT_PAGE;
  } else if (tab === "failed") {
    items = await QueueItem.find(query).sort({ updatedAt: -1 }).limit(200);
  } else {
    items = await QueueItem.find(query).sort({ order: 1, createdAt: 1 });
  }

  const etas = ["priority", "next", "missed"].includes(tab) ? await estimate(req.conn) : new Map();
  const counts = Object.fromEntries(
    await Promise.all(Object.entries(TABS).filter(([k]) => k !== "sent").map(async ([k, q]) => [k, await QueueItem.countDocuments({ accountId, ...q })]))
  );

  res.json({
    tab,
    items: items.map((i) => ({ ...i.toJSON(), eta: etas.get(i.id) ?? null })),
    counts,
    hasMore,
    settings: req.conn.settings.queue,
    connected: req.conn.state.status === "connected",
  });
});

// Schedule a message: to = phone number or chatId; text and/or one file (multipart "file");
// sendAt = empty (now) or a date-time (IST); queue = priority | next | hold
router.post("/:accountId/items", upload.single("file"), async (req, res) => {
  const { phone, chatId, text = "", sendAt, queue = "next" } = req.body ?? {};
  const conn = req.conn;
  if (!QUEUES.includes(queue)) throw new HttpError(400, "Unknown queue");
  const body = String(text).trim();
  if (!body && !req.file) throw new HttpError(400, "Type a message or attach a file");

  const to = { chat: null, phone: null, name: null, isGroup: false };
  if (chatId) {
    if (!mongoose.isValidObjectId(chatId)) throw new HttpError(400, "Chat not found");
    const chat = await Chat.findOne({ _id: chatId, accountId: conn.id });
    if (!chat) throw new HttpError(400, "Chat not found");
    Object.assign(to, { chat: chat._id, phone: chat.phone, name: chat.name, isGroup: chat.type === "group" });
  } else {
    const digits = String(phone ?? "").replace(/\D/g, "");
    if (digits.length === 10) throw new HttpError(400, "Add the country code in front, e.g. 91 for India: 91" + digits);
    if (digits.length < 11 || digits.length > 15) throw new HttpError(400, "Phone number with country code, digits only (e.g. 919876543210)");
    const chat = await Chat.findOne({ accountId: conn.id, phone: digits, type: "individual" });
    Object.assign(to, { chat: chat?._id ?? null, phone: digits, name: chat?.name ?? null });
  }

  const content = { type: "text", text: body };
  if (req.file) {
    if (!isStorageReady) throw new HttpError(503, "Media storage isn't set up, files can't be scheduled");
    const type = mediaTypeOf(req.file.mimetype);
    if (isTooLargeToSend(type, req.file.size)) throw new HttpError(413, tooLargeMessage(type));
    const stored = await uploadBuffer(req.file.buffer, {
      subfolder: String(conn.id),
      resourceType: RESOURCE_TYPE[type],
      fileName: type === "document" ? req.file.originalname : undefined,
      mimetype: req.file.mimetype,
    });
    Object.assign(content, {
      type,
      media: { ...stored, mimetype: req.file.mimetype, fileName: req.file.originalname, size: req.file.size },
    });
  }

  const item = new QueueItem({
    accountId: conn.id,
    source: "dashboard",
    to,
    content,
    queue,
    order: await nextOrder(conn.id, queue),
    sendAt: parseSendAt(sendAt),
    createdBy: req.user.id,
    createdByName: req.user.name,
  });
  item.log("queued", `By ${req.user.name}`);
  await item.save();
  announce(conn.id);
  res.status(201).json({ item });
});

const editable = (item) => ["queued", "missed", "failed"].includes(item.status);

// Edit text / send time / queue of a waiting item
router.patch("/:accountId/items/:itemId", async (req, res) => {
  const item = req.item;
  if (!editable(item)) throw new HttpError(400, "Only waiting messages can be changed");
  const { text, sendAt, queue } = req.body ?? {};
  if (text !== undefined) {
    if (!String(text).trim() && !item.content.media?.url) throw new HttpError(400, "The message can't be empty");
    item.content.text = String(text).trim();
  }
  if (sendAt !== undefined) {
    item.sendAt = parseSendAt(sendAt);
    if (item.status === "missed") item.status = "queued"; // a new time = a fresh chance
  }
  if (queue !== undefined && queue !== item.queue) {
    if (!QUEUES.includes(queue)) throw new HttpError(400, "Unknown queue");
    item.queue = queue;
    item.order = await nextOrder(item.accountId, queue);
  }
  item.log("edited", `By ${req.user.name}`);
  await item.save();
  announce(item.accountId);
  res.json({ item });
});

// Drag & drop: the new order of a whole queue tab
router.post("/:accountId/reorder", async (req, res) => {
  const { queue, ids } = req.body ?? {};
  if (!QUEUES.includes(queue) || !Array.isArray(ids) || !ids.every((id) => mongoose.isValidObjectId(id))) throw new HttpError(400, "Bad order");
  await reorder(req.conn.id, queue, ids);
  res.json({ ok: true });
});

router.post("/:accountId/items/:itemId/move", async (req, res) => {
  if (!["up", "down"].includes(req.body?.direction)) throw new HttpError(400, "direction: up or down");
  await moveStep(req.item, req.body.direction);
  res.json({ item: req.item });
});

// Top of ⚡ Priority, no waiting time; also for missed / failed items (fresh attempts)
router.post("/:accountId/items/:itemId/send-now", async (req, res) => {
  const item = req.item;
  if (!editable(item)) throw new HttpError(400, "Only waiting messages can be sent now");
  Object.assign(item, { status: "queued", queue: "priority", sendAt: null, nextAttemptAt: null, attempts: 0, lastError: null });
  item.order = await nextOrder(item.accountId, "priority", { first: true });
  item.log("queued", `Send now, by ${req.user.name}`);
  await item.save();
  announce(item.accountId);
  res.json({ item });
});

router.post("/:accountId/items/:itemId/cancel", async (req, res) => {
  const item = req.item;
  if (!editable(item)) throw new HttpError(400, "Only waiting messages can be cancelled");
  item.status = "cancelled";
  item.log("cancelled", `By ${req.user.name}`);
  await item.save();
  // A dashboard file that will never be sent is deleted right away (exact public_id)
  if (item.source === "dashboard" && item.content.media?.publicId) await deleteAsset(item.content.media.publicId, item.content.media.resourceType).catch(() => {});
  announce(item.accountId);
  res.json({ item });
});

export default router;
