import { isJidBroadcast, isJidGroup, isJidNewsletter, isLidUser, isPnUser, jidDecode, jidNormalizedUser } from "@whiskeysockets/baileys";
import Chat from "./chat.model.js";
import Message from "./message.model.js";
import Contact from "./contact.model.js";
import { parseMessage, previewOf, statusFrom, timestampOf, editFromUpdate, fieldsOf } from "./parse.js";
import { decryptSecretMessage } from "./secret.js";
import { decodeRaw, encodeRaw, fetchMedia, isTooLarge } from "./media.service.js";
import { emitTo, inboxRoom, queueRoom } from "../../realtime/io.js";
import QueueItem from "../queue/queueItem.model.js";
import { deleteAsset } from "../../services/storage.service.js";

export const HISTORY_PER_CHAT = 50;
const STATUS_RANK = { pending: 0, sent: 1, delivered: 2, read: 3 };

// ---- live events to the browser (only users with inbox.view + access to the number) ----

export const emitChat = (chat) => emitTo(inboxRoom(chat.accountId), "inbox:chat", chat.toJSON());
export const emitMessage = (msg) => emitTo(inboxRoom(msg.accountId), "inbox:message", msg.toJSON());

// ---- who is this? ----

// Status updates, channels and broadcast lists are not chats
const isIgnored = (jid) => !jid || isJidBroadcast(jid) || isJidNewsletter(jid);

const phoneOf = (pnJid) => (pnJid ? (jidDecode(pnJid)?.user ?? null) : null);

// The phone-number JID of a person, from the message key, the "alt" id or the LID mapping store
async function resolvePerson(socket, jid, alt) {
  if (isPnUser(jid)) return { pn: jidNormalizedUser(jid), lid: alt && isLidUser(alt) ? jidNormalizedUser(alt) : null };
  if (isLidUser(jid)) {
    let pn = alt && isPnUser(alt) ? jidNormalizedUser(alt) : null;
    if (!pn) {
      try {
        const found = await socket?.signalRepository?.lidMapping?.getPNForLID(jid);
        pn = found ? jidNormalizedUser(found) : null;
      } catch {
        pn = null;
      }
    }
    return { pn, lid: jidNormalizedUser(jid) };
  }
  return { pn: null, lid: null };
}

async function contactName(accountId, jids) {
  const list = jids.filter(Boolean);
  if (!list.length) return null;
  const contacts = await Contact.find({ accountId, jid: { $in: list } }).lean();
  for (const jid of list) {
    const c = contacts.find((x) => x.jid === jid);
    if (c?.name || c?.notify) return c.name || c.notify;
  }
  return null;
}

async function rememberNotify(accountId, jid, notify) {
  if (!jid || !notify) return;
  await Contact.updateOne({ accountId, jid }, { $set: { notify } }, { upsert: true });
}

// Moves everything of the LID-only chat into the phone-number chat
async function mergeChats(from, into) {
  const moved = await Message.find({ chat: from._id }, { waId: 1 }).lean();
  const existing = new Set((await Message.find({ chat: into._id, waId: { $in: moved.map((m) => m.waId) } }, { waId: 1 }).lean()).map((m) => m.waId));
  await Message.deleteMany({ chat: from._id, waId: { $in: [...existing] } });
  await Message.updateMany({ chat: from._id }, { $set: { chat: into._id } });
  into.unreadCount += from.unreadCount;
  if (!into.lastMessageAt || (from.lastMessageAt && from.lastMessageAt > into.lastMessageAt)) {
    into.lastMessage = from.lastMessage;
    into.lastMessageAt = from.lastMessageAt;
  }
  into.lid ??= from.lid;
  await into.save();
  await from.deleteOne();
  emitTo(inboxRoom(into.accountId), "inbox:chat-removed", { id: from.id });
  emitChat(into);
}

// The chat a message belongs to (created on first sight). Individuals are keyed by phone number when known.
export async function chatFor(conn, socket, remoteJid, remoteJidAlt, { pushName, fromMe } = {}) {
  const accountId = conn.id;

  if (isJidGroup(remoteJid)) {
    let chat = await Chat.findOne({ accountId, jid: remoteJid });
    if (!chat) {
      let name = null;
      try {
        name = (await socket.groupMetadata(remoteJid))?.subject ?? null;
      } catch {
        /* name comes later via groups.update */
      }
      chat = await Chat.create({ accountId, jid: remoteJid, type: "group", name });
    }
    return chat;
  }

  const { pn, lid } = await resolvePerson(socket, remoteJid, remoteJidAlt);
  const key = pn ?? lid ?? jidNormalizedUser(remoteJid);
  if (!fromMe) await rememberNotify(accountId, key, pushName);

  let chat = await Chat.findOne({ accountId, jid: key });
  const lidChat = pn && lid ? await Chat.findOne({ accountId, jid: lid }) : null;
  if (chat && lidChat) await mergeChats(lidChat, chat);
  if (!chat && lidChat) {
    // Known by LID so far, now we know the number
    lidChat.jid = pn;
    lidChat.phone = phoneOf(pn);
    lidChat.lid = lid;
    await lidChat.save();
    chat = lidChat;
  }
  if (!chat) {
    const name = (await contactName(accountId, [pn, lid])) ?? (fromMe ? null : pushName) ?? null;
    chat = await Chat.create({ accountId, jid: key, lid, type: "individual", phone: phoneOf(pn), name });
  } else if (!chat.name && !fromMe && pushName) {
    chat.name = pushName;
    await chat.save();
  }
  return chat;
}

// ---- messages ----

async function senderOf(conn, socket, msg, chat) {
  if (msg.key.fromMe) return undefined;
  if (chat.type === "individual") return { phone: chat.phone ?? undefined, name: chat.name ?? undefined };
  const participant = msg.key.participant;
  const { pn, lid } = await resolvePerson(socket, participant, msg.key.participantAlt);
  await rememberNotify(conn.id, pn ?? lid, msg.pushName);
  const name = (await contactName(conn.id, [pn, lid])) ?? msg.pushName ?? undefined;
  return { phone: phoneOf(pn) ?? undefined, name };
}

async function findTarget(accountId, chat, waId) {
  return waId ? Message.findOne({ accountId, chat: chat._id, waId }) : null;
}

export async function refreshLastMessage(chat) {
  const last = await Message.findOne({ chat: chat._id }).sort({ timestamp: -1 });
  chat.lastMessage = last
    ? { preview: previewOf(last), fromMe: last.fromMe, senderName: last.sender?.name, at: last.timestamp }
    : undefined;
  chat.lastMessageAt = last?.timestamp ?? null;
}

// Handles one WhatsApp message. Returns the chat when something changed (history import batches the events).
async function handleMessage(conn, socket, msg, { source, notify }) {
  const remoteJid = msg.key?.remoteJid;
  if (isIgnored(remoteJid) || !msg.key.id) return null;
  const parsed = parseMessage(msg);
  if (!parsed) return null;
  // Message kinds we don't know yet: log their shape (field names only) to add support later
  if (parsed.kind === "message" && parsed.fields.type === "unsupported") {
    conn.logger.warn(`Inbox: unsupported message shape ${JSON.stringify(shapeOf(msg.message))}`);
  }

  const chat = await chatFor(conn, socket, remoteJid, msg.key.remoteJidAlt, { pushName: msg.pushName, fromMe: msg.key.fromMe });
  const live = source === "live";

  if (parsed.kind === "reaction") {
    const target = await findTarget(conn.id, chat, parsed.targetId);
    if (!target) return null;
    const sender = msg.key.fromMe ? { phone: "me", name: "You" } : await senderOf(conn, socket, msg, chat);
    const by = sender?.phone ?? msg.key.participant ?? remoteJid;
    target.reactions = target.reactions.filter((r) => r.by !== by);
    if (parsed.emoji) target.reactions.push({ by, byName: sender?.name, emoji: parsed.emoji });
    await target.save();
    if (live) emitMessage(target);
    return null;
  }

  if (parsed.kind === "secret") {
    const target = await Message.findOne({ accountId: conn.id, chat: chat._id, waId: parsed.targetId }).select("+secret");
    const fields = target?.secret ? decryptEdit(socket, msg, chat, target, parsed) : null;
    if (!fields) {
      const why = !target ? "original not found" : !target.secret ? "original has no saved secret" : "no key matched";
      conn.logger.warn(`Inbox: couldn't decrypt an edit (${why})`);
      return null;
    }
    parsed.kind = "edit";
    parsed.fields = fields;
  }

  if (parsed.kind === "revoke" || parsed.kind === "edit") {
    const target = await findTarget(conn.id, chat, parsed.targetId);
    if (!target) return null;
    if (parsed.kind === "revoke") {
      target.deleted = true;
      target.text = "";
    } else {
      target.text = parsed.fields.text;
      target.edited = true;
    }
    await target.save();
    if (live) emitMessage(target);
    if (chat.lastMessage?.at?.getTime() === target.timestamp.getTime()) {
      await refreshLastMessage(chat);
      await chat.save();
      if (live) emitChat(chat);
    }
    return null;
  }

  const fields = parsed.fields;
  const fromMe = Boolean(msg.key.fromMe);
  const timestamp = timestampOf(msg);
  const media = fields.media
    ? { ...fields.media, status: isTooLarge(fields.type, fields.media.size) ? "too_large" : live ? "downloading" : "pending" }
    : undefined;

  const doc = {
    accountId: conn.id,
    chat: chat._id,
    waId: msg.key.id,
    key: { remoteJid, fromMe, id: msg.key.id, participant: msg.key.participant ?? undefined },
    fromMe,
    sender: await senderOf(conn, socket, msg, chat),
    type: fields.type,
    text: fields.text ?? "",
    media,
    mediaRaw: fields.media ? encodeRaw(msg) : undefined,
    location: fields.location,
    contact: fields.contact,
    quoted: fields.quoted,
    status: fromMe ? (statusFrom(msg.status) ?? "sent") : undefined,
    readByUs: fromMe || !live,
    secret: secretOf(msg),
    source,
    timestamp,
  };

  const res = await Message.updateOne({ accountId: conn.id, chat: chat._id, waId: msg.key.id }, { $setOnInsert: doc }, { upsert: true });
  if (!res.upsertedCount) return null; // seen before (history + live overlap)

  if (!chat.lastMessageAt || timestamp >= chat.lastMessageAt) {
    chat.lastMessage = { preview: previewOf(fields), fromMe, senderName: doc.sender?.name, at: timestamp };
    chat.lastMessageAt = timestamp;
  }
  if (live && notify && !fromMe) chat.unreadCount += 1;
  await chat.save();

  if (live) {
    const saved = await Message.findOne({ accountId: conn.id, chat: chat._id, waId: msg.key.id });
    emitMessage(saved);
    emitChat(chat);
    if (media?.status === "downloading") downloadInBackground(conn, socket, saved, msg);
  }
  return chat;
}

async function downloadInBackground(conn, socket, message, waMessage) {
  const result = await fetchMedia({
    socket,
    waMessage,
    type: message.type,
    media: message.media,
    accountId: conn.id,
    logger: conn.logger,
    onProgress: progressEmitter(message),
  });
  const media = { ...message.media.toObject(), ...result };
  await Message.updateOne({ _id: message._id }, { $set: { media } });
  message.media = media;
  emitMessage(message);
}

// Media download progress for the bubble: a percentage, then "saving" (copy to Cloudinary)
function progressEmitter(message) {
  return (progress) =>
    emitTo(inboxRoom(message.accountId), "inbox:progress", { id: message.id, chat: String(message.chat), progress });
}

// Load media on request (history media is not downloaded by itself)
export async function loadMedia(conn, messageId) {
  const message = await Message.findOne({ _id: messageId, accountId: conn.id }).select("+mediaRaw");
  if (!message?.media) return null;
  if (message.media.status === "ready" || message.media.status === "downloading") return message;
  if (!message.mediaRaw) return message;

  message.media.status = "downloading";
  await message.save();
  emitMessage(message);
  const result = await fetchMedia({
    socket: conn.sock,
    waMessage: decodeRaw(message.mediaRaw),
    type: message.type,
    media: message.media,
    accountId: conn.id,
    logger: conn.logger,
    onProgress: progressEmitter(message),
  });
  Object.assign(message.media, result);
  await message.save();
  emitMessage(message);
  return message;
}

// Keeps the newest HISTORY_PER_CHAT messages of a chat; only imported (history) messages are removed
async function pruneHistory(chatId) {
  const extra = await Message.find({ chat: chatId }, { _id: 1, source: 1 }).sort({ timestamp: -1 }).skip(HISTORY_PER_CHAT).lean();
  const ids = extra.filter((m) => m.source === "history").map((m) => m._id);
  if (ids.length) await Message.deleteMany({ _id: { $in: ids } });
}

// A queued message got a tick: the queue item follows (sent → delivered → read)
async function syncQueueItem(accountId, waId, status) {
  if (status !== "delivered" && status !== "read") return;
  const item = await QueueItem.findOne({ accountId, waId });
  if (!item || STATUS_RANK[status] <= (STATUS_RANK[item.status] ?? -1)) return;
  item.status = status;
  item[status === "read" ? "readAt" : "deliveredAt"] = new Date();
  if (status === "read" && !item.deliveredAt) item.deliveredAt = item.readAt;
  item.log(status);
  await item.save();
  emitTo(queueRoom(accountId), "queue:changed", { accountId: String(accountId) });
}

// The messageSecret of a message (base64), kept to decrypt its later edits
function secretOf(msg) {
  const secret = msg.message?.messageContextInfo?.messageSecret;
  return secret?.length ? Buffer.from(secret).toString("base64") : undefined;
}

// Decrypts a secretEncryptedMessage edit. Tries the phone-number and LID forms of both senders.
function decryptEdit(socket, msg, chat, target, parsed) {
  const me = socket.authState?.creds?.me ?? {};
  const own = [me.id, me.lid];
  const theirs =
    chat.type === "group"
      ? [target.key?.participant, target.sender?.phone && `${target.sender.phone}@s.whatsapp.net`]
      : [target.key?.remoteJid, chat.jid, chat.lid];
  const editor = msg.key.fromMe
    ? own
    : chat.type === "group"
      ? [msg.key.participant, msg.key.participantAlt]
      : [msg.key.remoteJid, msg.key.remoteJidAlt, chat.jid, chat.lid];
  const content = decryptSecretMessage({
    msgId: target.waId,
    secret: target.secret,
    encPayload: parsed.encPayload,
    encIv: parsed.encIv,
    encType: parsed.encType,
    origSenders: target.fromMe ? own : theirs,
    editorSenders: editor,
  });
  return content ? fieldsOf(content) : null;
}

// Field names of a (proto) object, a few levels deep, without any values
function shapeOf(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 3) return typeof obj;
  return Object.fromEntries(Object.keys(obj).filter((k) => obj[k] != null).map((k) => [k, shapeOf(obj[k], depth + 1)]));
}

// An edit reported through messages.update (Baileys' way for edits it decoded itself)
async function applyEditUpdate(conn, key, update) {
  const fields = editFromUpdate(update);
  if (!fields || !key?.id) return;
  const target = await Message.findOne({ accountId: conn.id, waId: key.id });
  if (!target || target.deleted || (target.edited && target.text === fields.text)) return;
  target.text = fields.text;
  target.edited = true;
  await target.save();
  emitMessage(target);
  const chat = await Chat.findById(target.chat);
  if (chat?.lastMessage?.at?.getTime() === target.timestamp.getTime()) {
    await refreshLastMessage(chat);
    await chat.save();
    emitChat(chat);
  }
}

// ---- event wiring (called for every new Baileys socket of a number) ----

export function attachInbox(conn, socket) {
  // One event at a time per number: avoids creating the same chat twice
  const run = (task) => {
    conn.inboxQueue = (conn.inboxQueue ?? Promise.resolve()).then(() => (conn.sock === socket ? task() : null)).catch((err) =>
      conn.logger.error(`Inbox: ${err.message}`)
    );
  };

  socket.ev.on("messages.upsert", ({ messages, type }) =>
    run(async () => {
      for (const msg of messages) await handleMessage(conn, socket, msg, { source: "live", notify: type === "notify" });
    })
  );

  // First link: recent chats and messages. Keep the newest HISTORY_PER_CHAT per chat.
  socket.ev.on("messaging-history.set", ({ chats, contacts, messages }) =>
    run(async () => {
      await saveContacts(conn, contacts ?? []);

      const byChat = new Map();
      for (const msg of messages ?? []) {
        const jid = msg.key?.remoteJid;
        if (!byChat.has(jid)) byChat.set(jid, []);
        byChat.get(jid).push(msg);
      }
      const touched = new Map();
      for (const list of byChat.values()) {
        list.sort((a, b) => timestampOf(b) - timestampOf(a));
        for (const msg of list.slice(0, HISTORY_PER_CHAT)) {
          const chat = await handleMessage(conn, socket, msg, { source: "history", notify: false });
          if (chat) touched.set(chat.id, chat);
        }
      }
      for (const id of touched.keys()) await pruneHistory(id);

      // Unread counts and names as the phone has them
      for (const c of chats ?? []) {
        if (isIgnored(c.id)) continue;
        const chat = await findChat(conn, socket, c.id);
        if (!chat) continue;
        if (c.unreadCount != null) chat.unreadCount = Math.max(0, c.unreadCount);
        if (!chat.name && c.name) chat.name = c.name;
        await chat.save();
      }
      emitTo(inboxRoom(conn.id), "inbox:refresh", { accountId: conn.id });
    })
  );

  socket.ev.on("messages.update", (updates) =>
    run(async () => {
      for (const { key, update } of updates) {
        if (update.message) await applyEditUpdate(conn, key, update);
        const status = statusFrom(update.status);
        if (!status || !key?.id) continue;
        const message = await Message.findOne({ accountId: conn.id, waId: key.id, fromMe: true });
        if (!message || STATUS_RANK[status] <= (STATUS_RANK[message.status] ?? -1)) continue;
        message.status = status;
        await message.save();
        emitMessage(message);
        await syncQueueItem(conn.id, key.id, status);
      }
    })
  );

  // Read on the phone → unread goes to 0 here too
  socket.ev.on("chats.update", (updates) =>
    run(async () => {
      for (const u of updates) {
        if (u.unreadCount == null || isIgnored(u.id)) continue;
        const chat = await findChat(conn, socket, u.id);
        if (!chat || chat.unreadCount === Math.max(0, u.unreadCount)) continue;
        chat.unreadCount = Math.max(0, u.unreadCount);
        await chat.save();
        emitChat(chat);
      }
    })
  );

  socket.ev.on("contacts.upsert", (contacts) => run(() => saveContacts(conn, contacts)));
  socket.ev.on("contacts.update", (contacts) => run(() => saveContacts(conn, contacts)));

  socket.ev.on("groups.update", (groups) =>
    run(async () => {
      for (const g of groups) {
        if (!g.id || !g.subject) continue;
        const chat = await Chat.findOneAndUpdate({ accountId: conn.id, jid: g.id }, { $set: { name: g.subject } }, { new: true });
        if (chat) emitChat(chat);
      }
    })
  );

  // A LID got its phone number: move the LID-only chat over
  socket.ev.on("lid-mapping.update", ({ lid, pn }) =>
    run(async () => {
      if (!lid || !pn) return;
      const lidJid = jidNormalizedUser(lid);
      const pnJid = jidNormalizedUser(pn);
      const lidChat = await Chat.findOne({ accountId: conn.id, jid: lidJid });
      if (!lidChat) return;
      const pnChat = await Chat.findOne({ accountId: conn.id, jid: pnJid });
      if (pnChat) return mergeChats(lidChat, pnChat);
      lidChat.jid = pnJid;
      lidChat.lid = lidJid;
      lidChat.phone = phoneOf(pnJid);
      await lidChat.save();
      emitChat(lidChat);
    })
  );
}

async function findChat(conn, socket, jid) {
  if (isJidGroup(jid)) return Chat.findOne({ accountId: conn.id, jid });
  const { pn, lid } = await resolvePerson(socket, jid);
  return Chat.findOne({ accountId: conn.id, jid: { $in: [pn, lid, jidNormalizedUser(jid)].filter(Boolean) } });
}

// Saves names from the phone's address book / WhatsApp profiles and renames matching chats
async function saveContacts(conn, contacts) {
  for (const c of contacts) {
    if (!c.id || isIgnored(c.id) || isJidGroup(c.id)) continue;
    const pnJid = isPnUser(c.id) ? jidNormalizedUser(c.id) : c.phoneNumber && isPnUser(c.phoneNumber) ? jidNormalizedUser(c.phoneNumber) : null;
    const jid = pnJid ?? jidNormalizedUser(c.id);
    const set = {};
    if (c.name) set.name = c.name;
    if (c.notify) set.notify = c.notify;
    if (!Object.keys(set).length) continue;
    await Contact.updateOne({ accountId: conn.id, jid }, { $set: set }, { upsert: true });

    const chat = await Chat.findOne({ accountId: conn.id, jid });
    const name = c.name || c.notify;
    // An address-book name wins over the person's own WhatsApp name
    if (chat && name && chat.name !== name && (c.name || !chat.name)) {
      chat.name = name;
      await chat.save();
      emitChat(chat);
    }
  }
}

// ---- used by the API ----

// Dashboard opened the chat: unread → 0 and, if this number sends read receipts, blue ticks to the sender
export async function markChatRead(conn, chat) {
  const unread = await Message.find({ chat: chat._id, fromMe: false, readByUs: false }).sort({ timestamp: -1 }).limit(100).lean();
  if (conn.settings.sendReadReceipts && conn.sock && unread.length) {
    try {
      await conn.sock.readMessages(unread.map((m) => ({ remoteJid: m.key.remoteJid, id: m.key.id, participant: m.key.participant, fromMe: false })));
    } catch (err) {
      conn.logger.warn(`Read receipts failed: ${err.message}`);
    }
  }
  if (unread.length) await Message.updateMany({ _id: { $in: unread.map((m) => m._id) } }, { $set: { readByUs: true } });
  if (chat.unreadCount) {
    chat.unreadCount = 0;
    await chat.save();
    emitChat(chat);
  }
}

// A number was removed from ChatWave: delete its chats, messages, names and media files
export async function removeInboxData(accountId, logger) {
  const withMedia = await Message.find({ accountId, "media.publicId": { $exists: true } }, { media: 1 }).lean();
  for (const m of withMedia) {
    try {
      await deleteAsset(m.media.publicId, m.media.resourceType);
    } catch (err) {
      logger?.warn(`Deleting media ${m.media.publicId} failed: ${err.message}`);
    }
  }
  await Promise.all([Message.deleteMany({ accountId }), Chat.deleteMany({ accountId }), Contact.deleteMany({ accountId })]);

  // Queue: dashboard items go (with files never sent); API items stay forever, unsent ones are cancelled
  const unsent = ["queued", "missed", "sending", "failed", "cancelled"];
  const withFiles = await QueueItem.find({ accountId, status: { $in: unsent }, "content.media.publicId": { $exists: true } }).lean();
  for (const item of withFiles) await deleteAsset(item.content.media.publicId, item.content.media.resourceType).catch(() => {});
  await QueueItem.deleteMany({ accountId, source: "dashboard" });
  await QueueItem.updateMany(
    { accountId, source: "api", status: { $in: ["queued", "missed", "sending"] } },
    { $set: { status: "cancelled", lastError: "The WhatsApp number was removed" }, $push: { history: { at: new Date(), status: "cancelled", note: "Number removed" } } }
  );
}
