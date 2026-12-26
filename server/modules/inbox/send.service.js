import { generateMessageIDV2 } from "@whiskeysockets/baileys";
import Message from "./message.model.js";
import Chat from "./chat.model.js";
import { chatFor, emitChat, emitMessage, refreshLastMessage } from "./inbox.service.js";
import { previewOf } from "./parse.js";
import { isTooLargeToSend, tooLargeMessage } from "../settings/settings.service.js";
import { isStorageReady, uploadBuffer, sendableMedia } from "../../services/storage.service.js";
import { HttpError } from "../../utils/httpError.js";
import { emitTo, inboxRoom } from "../../realtime/io.js";

// WhatsApp's own limits for changing a sent message
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000;

const RESOURCE_TYPE = { image: "image", video: "video", audio: "video", document: "raw" };

function liveSocket(conn) {
  if (conn.state.status !== "connected" || !conn.sock) throw new HttpError(409, `"${conn.label}" is not connected to WhatsApp`);
  return conn.sock;
}

// Uploaded file → WhatsApp media kind
function mediaTypeOf(mimetype = "") {
  if (mimetype.startsWith("image/") && mimetype !== "image/gif") return "image";
  if (mimetype.startsWith("video/")) return "video";
  if (mimetype.startsWith("audio/")) return "audio";
  return "document";
}

// A WhatsApp message to quote, rebuilt from what we stored
async function quotedFor(chat, quotedId) {
  if (!quotedId) return {};
  const target = await Message.findOne({ _id: quotedId, chat: chat._id });
  if (!target || target.deleted) throw new HttpError(400, "The message to reply to was not found");
  return {
    quoted: { key: target.key.toObject(), message: { conversation: previewOf(target) } },
    info: { waId: target.waId, preview: previewOf(target), senderName: target.fromMe ? "You" : target.sender?.name, fromMe: target.fromMe },
  };
}

// Sends a reply from the inbox (no queue). The message shows at once as "pending", then gets its ticks.
export async function sendToChat(conn, chat, { text = "", file, quotedId }, user) {
  const sock = liveSocket(conn);
  text = String(text ?? "").trim();
  if (!text && !file) throw new HttpError(400, "Type a message or attach a file");

  const type = file ? mediaTypeOf(file.mimetype) : "text";
  if (file && isTooLargeToSend(type, file.size)) throw new HttpError(413, tooLargeMessage(type));
  const { quoted, info } = await quotedFor(chat, quotedId);

  const message = await createOutgoing(conn, sock, chat, {
    type,
    text,
    media: file ? { status: isStorageReady ? "downloading" : "unavailable", mimetype: file.mimetype, fileName: file.originalname, size: file.size } : undefined,
    quoted: info,
    sentByUser: user.id,
    sentByName: user.name,
  });

  const content = file
    ? {
        [type]: file.buffer,
        mimetype: file.mimetype,
        ...(type === "document" ? { fileName: file.originalname } : {}),
        ...(text && type !== "audio" ? { caption: text } : {}),
      }
    : { text };

  // Answer now; WhatsApp upload (slow for videos) and our copy on Cloudinary run in the background
  // and reach the browser over the socket. Waiting here made proxies cut big uploads off.
  Promise.all([
    deliver(conn, sock, chat, message, content, quoted),
    file && isStorageReady ? storeCopy(conn, message, file, type) : null,
  ]).catch((err) => conn.logger.error(`Send: ${err.message}`));
  return message;
}

// The outgoing message in the chat, shown at once as "pending" (created before sending, so the
// echo Baileys emits for our own message finds it and doesn't create a second one)
async function createOutgoing(conn, sock, chat, fields) {
  const waId = generateMessageIDV2(sock.user?.id);
  const message = await Message.create({
    accountId: conn.id,
    chat: chat._id,
    waId,
    key: { remoteJid: chat.jid, fromMe: true, id: waId },
    fromMe: true,
    status: "pending",
    readByUs: true,
    timestamp: new Date(),
    ...fields,
  });
  chat.lastMessage = { preview: previewOf(message), fromMe: true, at: message.timestamp };
  chat.lastMessageAt = message.timestamp;
  await chat.save();
  emitMessage(message);
  emitChat(chat);
  return message;
}

// Sends to WhatsApp. Returns { ok, error }.
async function deliver(conn, sock, chat, message, content, quoted) {
  let result;
  try {
    const sent = await sock.sendMessage(chat.jid, content, { messageId: message.waId, ...(quoted ? { quoted } : {}) });
    const secret = sent?.message?.messageContextInfo?.messageSecret;
    if (secret?.length) await Message.updateOne({ _id: message._id }, { $set: { secret: Buffer.from(secret).toString("base64") } });
    // Ticks may already have moved on via messages.update; only leave "pending"
    await Message.updateOne({ _id: message._id, status: "pending" }, { $set: { status: "sent" } });
    result = { ok: true };
  } catch (err) {
    conn.logger.warn(`Send failed: ${err.message}`);
    await Message.updateOne({ _id: message._id }, { $set: { status: "failed" } });
    result = { ok: false, error: err.message };
  }
  emitMessage(await Message.findById(message._id));
  return result;
}

// Queue: sends one queued item now. A failed attempt leaves no message in the chat (the queue keeps the
// error and retries); a sent one stays in the chat labelled with who queued it.
// Returns { ok, error, message }.
export async function sendQueuedItem(conn, chat, item) {
  const sock = liveSocket(conn);
  const { type, text, media } = item.content;
  const by = item.source === "api" ? `API${item.createdByName ? ` · ${item.createdByName}` : ""}` : `Queue · ${item.createdByName ?? "dashboard"}`;

  const message = await createOutgoing(conn, sock, chat, {
    type,
    text,
    // The chat message takes over the file (removing the number deletes it by this exact public_id)
    media: media?.url
      ? { status: "ready", url: media.url, publicId: media.publicId, resourceType: media.resourceType, mimetype: media.mimetype, fileName: media.fileName, size: media.size }
      : undefined,
    sentByUser: item.createdBy,
    sentByName: by,
  });

  const content = media?.url
    ? {
        [type]: sendableMedia(media),
        mimetype: media.mimetype,
        ...(type === "document" ? { fileName: media.fileName } : {}),
        ...(text && type !== "audio" ? { caption: text } : {}),
      }
    : { text };

  const result = await deliver(conn, sock, chat, message, content);
  if (!result.ok) {
    await Message.deleteOne({ _id: message._id });
    emitTo(inboxRoom(conn.id), "inbox:message-removed", { id: message.id, chat: String(chat._id) });
    await refreshLastMessage(chat);
    await chat.save();
    emitChat(chat);
    return result;
  }
  return { ...result, message };
}

// Our own copy of a sent file, so the dashboard can show it
async function storeCopy(conn, message, file, type) {
  try {
    const stored = await uploadBuffer(file.buffer, {
      subfolder: String(conn.id),
      resourceType: RESOURCE_TYPE[type],
      fileName: type === "document" ? file.originalname : undefined,
      mimetype: file.mimetype,
    });
    await Message.updateOne(
      { _id: message._id },
      { $set: { "media.status": "ready", "media.url": stored.url, "media.publicId": stored.publicId, "media.resourceType": stored.resourceType } }
    );
  } catch (err) {
    conn.logger.warn(`Storing sent media failed: ${err.message}`);
    await Message.updateOne({ _id: message._id }, { $set: { "media.status": "failed" } });
  }
  emitMessage(await Message.findById(message._id));
}

async function ownMessage(conn, messageId) {
  const message = await Message.findOne({ _id: messageId, accountId: conn.id });
  if (!message) throw new HttpError(404, "Message not found");
  return message;
}

async function afterChange(message) {
  emitMessage(message);
  const chat = await Chat.findById(message.chat);
  if (chat?.lastMessage?.at?.getTime() === message.timestamp.getTime()) {
    await refreshLastMessage(chat);
    await chat.save();
    emitChat(chat);
  }
}

export async function editMessage(conn, messageId, newText) {
  const sock = liveSocket(conn);
  const message = await ownMessage(conn, messageId);
  const text = String(newText ?? "").trim();
  if (!message.fromMe || message.type !== "text" || message.deleted) throw new HttpError(400, "Only your own text messages can be edited");
  if (Date.now() - message.timestamp.getTime() > EDIT_WINDOW_MS) throw new HttpError(400, "Messages can only be edited for 15 minutes");
  if (!text) throw new HttpError(400, "The message can't be empty");

  await sock.sendMessage(message.key.remoteJid, { text, edit: message.key.toObject() });
  message.text = text;
  message.edited = true;
  await message.save();
  await afterChange(message);
  return message;
}

export async function deleteForEveryone(conn, messageId) {
  const sock = liveSocket(conn);
  const message = await ownMessage(conn, messageId);
  if (!message.fromMe || message.deleted) throw new HttpError(400, "Only your own messages can be deleted for everyone");
  if (Date.now() - message.timestamp.getTime() > DELETE_WINDOW_MS) throw new HttpError(400, "This message is too old to delete for everyone");

  await sock.sendMessage(message.key.remoteJid, { delete: message.key.toObject() });
  message.deleted = true;
  message.text = "";
  await message.save();
  await afterChange(message);
  return message;
}

// One reaction per WhatsApp number (like on the phone); "" removes it
export async function reactTo(conn, messageId, emoji) {
  const sock = liveSocket(conn);
  const message = await ownMessage(conn, messageId);
  if (message.deleted) throw new HttpError(400, "Can't react to a deleted message");
  const text = String(emoji ?? "");
  if ([...text].length > 2) throw new HttpError(400, "Pick one emoji");

  await sock.sendMessage(message.key.remoteJid, { react: { text, key: message.key.toObject() } });
  message.reactions = message.reactions.filter((r) => r.by !== "me");
  if (text) message.reactions.push({ by: "me", byName: "You", emoji: text });
  await message.save();
  emitMessage(message);
  return message;
}

// "+ New chat": checks the number on WhatsApp, then opens (or creates) its chat
export async function startChat(conn, phone) {
  const sock = liveSocket(conn);
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.length === 10) throw new HttpError(400, "Add the country code in front, e.g. 91 for India: 91" + digits);
  if (digits.length < 11 || digits.length > 15) throw new HttpError(400, "Phone number with country code, digits only (e.g. 919876543210)");

  const [result] = (await sock.onWhatsApp(digits)) ?? [];
  if (!result?.exists) throw new HttpError(404, `+${digits} is not on WhatsApp`);
  return chatFor(conn, sock, result.jid, undefined, { fromMe: true });
}
