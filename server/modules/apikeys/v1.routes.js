import { Router } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { ApiError, apiErrorHandler, apiKeyAuth, checkDailyLimit, fetchMediaUrl } from "./apikeys.service.js";
import QueueItem from "../queue/queueItem.model.js";
import { announce, nextOrder } from "../queue/queue.service.js";
import { mediaTypeOf, RESOURCE_TYPE } from "../queue/media.js";
import Chat from "../inbox/chat.model.js";
import { MEDIA_LIMITS } from "../inbox/media.service.js";
import { isTooLargeToSend, tooLargeMessage } from "../settings/settings.service.js";
import WaAccount from "../whatsapp/account.model.js";
import { listStatuses } from "../whatsapp/whatsapp.service.js";
import { isStorageReady, uploadBuffer } from "../../services/storage.service.js";

// Public API for other apps. Every message goes through the send queue of a number.
// Auth: "Authorization: Bearer cw_live_…". Errors: { error: { code, message } }.
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } });
const TYPES = ["text", "image", "video", "audio", "document"];

router.use(apiKeyAuth);

const ownsAccount = (key, accountId) => key.accounts.some((a) => String(a) === String(accountId));

// "from": our number (digits) or nothing (the key's default number)
async function resolveFrom(key, from) {
  let account;
  if (from === undefined || from === null || from === "") {
    if (!key.defaultAccount) throw new ApiError(422, "from_required", "This key has no default number: send 'from'");
    account = await WaAccount.findById(key.defaultAccount);
  } else {
    const digits = String(from).replace(/\D/g, "");
    account = await WaAccount.findOne({ number: digits });
  }
  if (!account || !ownsAccount(key, account._id)) throw new ApiError(403, "number_not_allowed", "This key can't send from that number");
  return account;
}

// The API's view of a queue item (no internal ids of WhatsApp)
function present(item, accountNumber) {
  return {
    id: item.id,
    status: item.status,
    from: accountNumber ?? null,
    to: item.to.isGroup ? { group: String(item.to.chat), name: item.to.name } : { phone: item.to.phone },
    type: item.content.type,
    text: item.content.text,
    priority: item.queue === "priority",
    sendAt: item.sendAt,
    queuedAt: item.createdAt,
    sentAt: item.sentAt ?? null,
    deliveredAt: item.deliveredAt ?? null,
    readAt: item.readAt ?? null,
    attempts: item.attempts,
    error: ["failed", "cancelled"].includes(item.status) ? item.lastError : null,
  };
}

async function accountNumber(accountId) {
  return (await WaAccount.findById(accountId).lean())?.number ?? null;
}

// POST /v1/messages — JSON, or multipart with a "file" field
router.post("/messages", upload.single("file"), async (req, res) => {
  const key = req.apiKey;
  const body = req.body ?? {};
  const { to, text = "", mediaUrl, sendAt, idempotencyKey } = body;
  const priority = body.priority === true || body.priority === "true";

  // Same idempotency key again → the message from the first call
  const idem = idempotencyKey ? String(idempotencyKey).slice(0, 200) : undefined;
  if (idem) {
    const existing = await QueueItem.findOne({ apiKey: key._id, idempotencyKey: idem });
    if (existing) {
      res.locals.itemId = existing._id;
      return res.status(200).json(present(existing, await accountNumber(existing.accountId)));
    }
  }

  const account = await resolveFrom(key, body.from);
  await checkDailyLimit(key);

  // Recipient: a phone number or an allowed group (id from GET /v1/groups)
  if (!to) throw new ApiError(422, "to_required", "'to' is required: a phone number with country code or a group id");
  const target = { chat: null, phone: null, name: null, isGroup: false };
  if (mongoose.isValidObjectId(String(to)) && String(to).length === 24) {
    if (!key.scopes.groups) throw new ApiError(403, "scope_groups", "This key may not send to groups");
    if (!key.groups.some((g) => String(g) === String(to))) throw new ApiError(403, "group_not_allowed", "This key may not send to that group");
    const chat = await Chat.findOne({ _id: to, accountId: account._id, type: "group" });
    if (!chat) throw new ApiError(404, "group_not_found", "That group doesn't belong to the 'from' number");
    Object.assign(target, { chat: chat._id, name: chat.name, isGroup: true });
  } else {
    if (!key.scopes.individuals) throw new ApiError(403, "scope_individuals", "This key may not send to individual numbers");
    const digits = String(to).replace(/\D/g, "");
    if (digits.length < 11 || digits.length > 15) throw new ApiError(422, "invalid_to", "'to' must be a phone number with country code, e.g. 919876543210");
    if (key.individualsMode === "allowlist" && !key.individuals.includes(digits)) throw new ApiError(403, "number_not_allowed", "This key may not send to that number");
    const chat = await Chat.findOne({ accountId: account._id, phone: digits, type: "individual" });
    Object.assign(target, { chat: chat?._id ?? null, phone: digits, name: chat?.name ?? null });
  }

  // Content
  const message = String(text ?? "").trim();
  const content = { type: "text", text: message };
  let file = req.file ? { buffer: req.file.buffer, mimetype: req.file.mimetype, fileName: req.file.originalname } : null;
  if (!file && mediaUrl) file = await fetchMediaUrl(String(mediaUrl), Math.max(...Object.values(MEDIA_LIMITS)));
  if (file) {
    if (!key.scopes.media) throw new ApiError(403, "scope_media", "This key may not send media");
    if (!isStorageReady) throw new ApiError(503, "media_unavailable", "Media can't be sent right now");
    const type = body.type && body.type !== "text" ? body.type : mediaTypeOf(file.mimetype);
    if (!TYPES.includes(type) || type === "text") throw new ApiError(422, "invalid_type", `'type' must be one of ${TYPES.join(", ")}`);
    if (isTooLargeToSend(type, file.buffer.length)) throw new ApiError(413, "file_too_large", tooLargeMessage(type));
    const stored = await uploadBuffer(file.buffer, {
      subfolder: String(account._id),
      resourceType: RESOURCE_TYPE[type],
      fileName: type === "document" ? file.fileName : undefined,
      mimetype: file.mimetype,
    });
    Object.assign(content, { type, media: { ...stored, mimetype: file.mimetype, fileName: file.fileName, size: file.buffer.length } });
  } else if (!message) {
    throw new ApiError(422, "empty_message", "Send 'text', 'mediaUrl' or a 'file'");
  }

  let when = null;
  if (sendAt) {
    when = new Date(String(sendAt));
    if (Number.isNaN(when.getTime())) throw new ApiError(422, "invalid_send_at", "'sendAt' must be an ISO date, e.g. 2026-10-08T10:00:00+05:30");
  }
  if (priority && !key.scopes.priority) throw new ApiError(403, "scope_priority", "This key may not use priority");

  const queue = priority ? "priority" : "next";
  const item = new QueueItem({
    accountId: account._id,
    source: "api",
    to: target,
    content,
    queue,
    order: await nextOrder(account._id, queue),
    sendAt: when,
    apiKey: key._id,
    createdByName: key.name,
    idempotencyKey: idem,
    apiRequest: {
      from: body.from ?? null,
      to,
      type: body.type ?? null,
      text: message,
      mediaUrl: mediaUrl ?? null,
      file: req.file ? { name: req.file.originalname, mimetype: req.file.mimetype, size: req.file.size } : null,
      sendAt: sendAt ?? null,
      priority,
      idempotencyKey: idem ?? null,
      ip: req.ip,
    },
  });
  item.log("queued", `API key "${key.name}"`);
  try {
    await item.save();
  } catch (err) {
    // Two calls with the same idempotency key at the same moment: answer with the first one
    if (err.code === 11000 && idem) {
      const existing = await QueueItem.findOne({ apiKey: key._id, idempotencyKey: idem });
      res.locals.itemId = existing._id;
      return res.status(200).json(present(existing, account.number));
    }
    throw err;
  }
  announce(account._id);
  res.locals.itemId = item._id;
  res.status(201).json(present(item, account.number));
});

// A message created by this key (others' messages are "not found")
async function ownItem(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(404, "not_found", "Message not found");
  const item = await QueueItem.findOne({ _id: req.params.id, apiKey: req.apiKey._id });
  if (!item) throw new ApiError(404, "not_found", "Message not found");
  res.locals.itemId = item._id;
  return item;
}

router.get("/messages/:id", async (req, res) => {
  const item = await ownItem(req, res);
  res.json(present(item, await accountNumber(item.accountId)));
});

// Cancel while it's still waiting
router.delete("/messages/:id", async (req, res) => {
  const item = await ownItem(req, res);
  if (!["queued", "missed", "failed"].includes(item.status)) throw new ApiError(409, "not_cancellable", `The message is already ${item.status}`);
  item.status = "cancelled";
  item.lastError = "Cancelled by the API client";
  item.log("cancelled", `API key "${req.apiKey.name}"`);
  await item.save();
  announce(item.accountId);
  res.json(present(item, await accountNumber(item.accountId)));
});

// Groups this key may send to (optionally of one number: ?from=919…)
router.get("/groups", async (req, res) => {
  const key = req.apiKey;
  if (!key.scopes.groups) return res.json({ groups: [] });
  const query = { _id: { $in: key.groups }, type: "group", accountId: { $in: key.accounts } };
  if (req.query.from) query.accountId = (await resolveFrom(key, req.query.from))._id;
  const [chats, accounts] = await Promise.all([Chat.find(query).sort({ name: 1 }), WaAccount.find({ _id: { $in: key.accounts } }).lean()]);
  const numberOf = new Map(accounts.map((a) => [String(a._id), a.number]));
  res.json({ groups: chats.map((c) => ({ id: c.id, name: c.name, from: numberOf.get(String(c.accountId)) ?? null })) });
});

// Numbers this key may send from
router.get("/numbers", async (req, res) => {
  const key = req.apiKey;
  const statuses = listStatuses({ ids: key.accounts.map(String) });
  res.json({
    numbers: statuses.map((s) => ({
      number: s.account?.number ?? null,
      label: s.label,
      connected: s.status === "connected",
      default: String(key.defaultAccount) === s.id,
    })),
  });
});

router.use((_req, _res) => {
  throw new ApiError(404, "not_found", "Unknown endpoint");
});
router.use(apiErrorHandler);

export default router;
