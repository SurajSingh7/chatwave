import { Router } from "express";
import mongoose from "mongoose";
import Chat from "./chat.model.js";
import Message from "./message.model.js";
import multer from "multer";
import { loadMedia, markChatRead } from "./inbox.service.js";
import { sendToChat, editMessage, deleteForEveryone, reactTo, startChat } from "./send.service.js";
import { getConnection } from "../whatsapp/whatsapp.service.js";
import { canUseAccount } from "../whatsapp/access.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { HttpError } from "../../utils/httpError.js";

const router = Router();
const CHATS_PAGE = 30;
const MESSAGES_PAGE = 40;

router.use(requireAuth, requirePermission("inbox.view"));

// Param handlers pass their errors on explicitly (not every Express version catches them here)
const param = (fn) => (req, res, next, value) => Promise.resolve().then(() => fn(req, value)).then(() => next(), next);

// Every route works on one number the user may use
router.param(
  "accountId",
  param((req, accountId) => {
    if (!mongoose.isValidObjectId(accountId) || !canUseAccount(req.user, accountId)) throw new HttpError(404, "WhatsApp number not found");
    req.conn = getConnection(accountId);
  })
);

router.param(
  "chatId",
  param(async (req, chatId) => {
    if (!mongoose.isValidObjectId(chatId)) throw new HttpError(404, "Chat not found");
    req.chat = await Chat.findOne({ _id: chatId, accountId: req.conn.id });
    if (!req.chat) throw new HttpError(404, "Chat not found");
  })
);

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Chat list, newest first. ?filter=all|unread|groups &search= &before=<lastMessageAt of the last loaded chat>
router.get("/:accountId/chats", async (req, res) => {
  const { filter = "all", search = "", before } = req.query;
  const accountId = req.conn.id;
  const query = { accountId, lastMessageAt: { $ne: null } };
  if (filter === "unread") query.unreadCount = { $gt: 0 };
  if (filter === "groups") query.type = "group";
  const term = String(search).trim();
  if (term) {
    const rx = new RegExp(escapeRegex(term), "i");
    const digits = term.replace(/\D/g, "");
    query.$or = [{ name: rx }, ...(digits.length >= 3 ? [{ phone: new RegExp(digits) }] : [])];
  }
  if (before) query.lastMessageAt = { $ne: null, $lt: new Date(String(before)) };

  const [chats, unreadChats] = await Promise.all([
    Chat.find(query).sort({ lastMessageAt: -1 }).limit(CHATS_PAGE),
    Chat.countDocuments({ accountId, unreadCount: { $gt: 0 } }),
  ]);
  res.json({ chats, unreadChats, hasMore: chats.length === CHATS_PAGE });
});

router.get("/:accountId/chats/:chatId", (req, res) => {
  res.json({ chat: req.chat });
});

// Messages, oldest first. ?before=<timestamp of the oldest loaded message>
router.get("/:accountId/chats/:chatId/messages", async (req, res) => {
  const query = { chat: req.chat._id };
  if (req.query.before) query.timestamp = { $lt: new Date(String(req.query.before)) };
  const messages = await Message.find(query).sort({ timestamp: -1 }).limit(MESSAGES_PAGE);
  res.json({ messages: messages.reverse(), hasMore: messages.length === MESSAGES_PAGE });
});

router.post("/:accountId/chats/:chatId/read", async (req, res) => {
  await markChatRead(req.conn, req.chat);
  res.json({ chat: req.chat });
});

// ---- sending (Phase 4) ----

const reply = requirePermission("inbox.reply");
const MAX_UPLOAD = 50 * 1024 * 1024; // the biggest media limit (documents); per-type limits are checked later
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD, files: 1 } });

// Text and/or one file (multipart field "file"), optional quotedId
router.post("/:accountId/chats/:chatId/messages", reply, upload.single("file"), async (req, res) => {
  const message = await sendToChat(req.conn, req.chat, { text: req.body?.text, file: req.file, quotedId: req.body?.quotedId }, req.user);
  res.status(201).json({ message });
});

router.patch("/:accountId/messages/:messageId", reply, async (req, res) => {
  res.json({ message: await editMessage(req.conn, req.params.messageId, req.body?.text) });
});

router.delete("/:accountId/messages/:messageId", reply, async (req, res) => {
  res.json({ message: await deleteForEveryone(req.conn, req.params.messageId) });
});

router.post("/:accountId/messages/:messageId/react", reply, async (req, res) => {
  res.json({ message: await reactTo(req.conn, req.params.messageId, req.body?.emoji) });
});

// "+ New chat" to a number that may not have a chat yet
router.post("/:accountId/chats/new", requirePermission("messages.new"), async (req, res) => {
  res.status(201).json({ chat: await startChat(req.conn, req.body?.phone) });
});

// History media is downloaded on request
router.post("/:accountId/messages/:messageId/media", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.messageId)) throw new HttpError(404, "Message not found");
  const message = await loadMedia(req.conn, req.params.messageId);
  if (!message) throw new HttpError(404, "Message not found");
  res.json({ message });
});

export default router;
