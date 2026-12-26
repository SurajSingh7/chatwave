import { getContentType, normalizeMessageContent, proto, toNumber } from "@whiskeysockets/baileys";

// Turns a Baileys WAMessage into ChatWave's message shape. Returns one of:
//   { kind: "message", fields }                 a normal message to save
//   { kind: "reaction", targetId, emoji }       reaction on another message ("" = removed)
//   { kind: "revoke", targetId }                "deleted for everyone"
//   { kind: "edit", targetId, fields }          new text/caption of an earlier message
//   { kind: "secret", targetId, ... }           encrypted edit (decrypted with the original message's secret)
//   null                                        nothing to show (key exchange, settings, ...)

const MEDIA_KEYS = {
  imageMessage: "image",
  videoMessage: "video",
  audioMessage: "audio",
  documentMessage: "document",
  stickerMessage: "sticker",
};

export const PREVIEW = {
  image: "📷 Photo",
  video: "🎥 Video",
  gif: "GIF",
  audio: "🎵 Audio",
  voice: "🎤 Voice message",
  document: "📄 Document",
  sticker: "Sticker",
  location: "📍 Location",
  contact: "👤 Contact",
  poll: "📊 Poll",
  unsupported: "Unsupported message",
};

// Short text for the chat list and reply quotes
export function previewOf(fields) {
  if (fields.deleted) return "This message was deleted";
  if (fields.type === "text") return fields.text;
  if (fields.type === "document") return `📄 ${fields.media?.fileName || "Document"}`;
  const label = PREVIEW[fields.type] ?? "Message";
  return fields.text ? `${label}: ${fields.text}` : label;
}

const thumb = (bytes) => (bytes?.length ? `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}` : undefined);

function contentFields(content) {
  const type = getContentType(content);
  if (!type) return null;
  const m = content[type];

  if (type === "conversation") return { type: "text", text: content.conversation ?? "" };
  if (type === "extendedTextMessage") return { type: "text", text: m.text ?? "" };

  if (MEDIA_KEYS[type]) {
    let kind = MEDIA_KEYS[type];
    if (kind === "video" && m.gifPlayback) kind = "gif";
    if (kind === "audio" && m.ptt) kind = "voice";
    return {
      type: kind,
      text: m.caption ?? "",
      media: {
        status: "pending",
        mimetype: m.mimetype ?? undefined,
        fileName: m.fileName ?? m.title ?? undefined,
        size: m.fileLength != null ? toNumber(m.fileLength) : undefined,
        seconds: m.seconds ?? undefined,
        width: m.width ?? undefined,
        height: m.height ?? undefined,
        thumbnail: thumb(m.jpegThumbnail),
      },
    };
  }

  if (type === "locationMessage" || type === "liveLocationMessage") {
    return {
      type: "location",
      text: m.name || m.address || m.caption || "",
      location: { lat: m.degreesLatitude, lng: m.degreesLongitude, name: m.name || m.address || undefined },
    };
  }
  if (type === "contactMessage") {
    return { type: "contact", text: "", contact: { name: m.displayName, phone: phoneFromVcard(m.vcard) } };
  }
  if (type === "contactsArrayMessage") {
    const first = m.contacts?.[0];
    return {
      type: "contact",
      text: m.contacts?.length > 1 ? `${m.contacts.length} contacts` : "",
      contact: { name: m.displayName || first?.displayName, phone: phoneFromVcard(first?.vcard) },
    };
  }
  if (type.startsWith("pollCreationMessage")) return { type: "poll", text: m.name ?? "" };
  return { type: "unsupported", text: "" };
}

function phoneFromVcard(vcard) {
  const match = /waid=(\d+)/.exec(vcard ?? "") ?? /TEL[^:]*:([+\d\s-]+)/.exec(vcard ?? "");
  return match ? match[1].replace(/\D/g, "") : undefined;
}

function quotedFrom(content) {
  const type = getContentType(content);
  const ctx = type ? content[type]?.contextInfo : null;
  if (!ctx?.stanzaId || !ctx.quotedMessage) return undefined;
  const fields = contentFields(normalizeMessageContent(ctx.quotedMessage));
  return { waId: ctx.stanzaId, preview: fields ? previewOf(fields) : "Message", participant: ctx.participant ?? undefined };
}

export function parseMessage(msg) {
  const content = normalizeMessageContent(msg.message);
  if (!content) return null;
  const type = getContentType(content);
  if (!type) return null;

  if (type === "reactionMessage") {
    return { kind: "reaction", targetId: content.reactionMessage.key?.id, emoji: content.reactionMessage.text ?? "" };
  }
  if (type === "secretEncryptedMessage") {
    const s = content.secretEncryptedMessage;
    return { kind: "secret", targetId: s.targetMessageKey?.id, encPayload: s.encPayload, encIv: s.encIv, encType: s.secretEncType };
  }
  if (type === "protocolMessage") {
    const p = content.protocolMessage;
    if (p.type === proto.Message.ProtocolMessage.Type.REVOKE) return { kind: "revoke", targetId: p.key?.id };
    if (p.type === proto.Message.ProtocolMessage.Type.MESSAGE_EDIT && p.editedMessage) {
      const fields = contentFields(normalizeMessageContent(p.editedMessage));
      return fields ? { kind: "edit", targetId: p.key?.id, fields } : null;
    }
    return null;
  }
  // Key exchange / settings / call / ephemeral-setting messages carry nothing to show
  if (["senderKeyDistributionMessage", "messageContextInfo", "call", "keepInChatMessage", "pinInChatMessage"].includes(type)) {
    return null;
  }

  const fields = contentFields(content);
  if (!fields) return null;
  return { kind: "message", fields: { ...fields, quoted: quotedFrom(content) } };
}

export function timestampOf(msg) {
  const seconds = msg.messageTimestamp != null ? toNumber(msg.messageTimestamp) : 0;
  return seconds ? new Date(seconds * 1000) : new Date();
}

// Baileys numeric status → ours (own messages)
export function statusFrom(code) {
  const S = proto.WebMessageInfo.Status;
  if (code === S.ERROR) return "failed";
  if (code === S.PENDING) return "pending";
  if (code === S.SERVER_ACK) return "sent";
  if (code === S.DELIVERY_ACK) return "delivered";
  if (code === S.READ || code === S.PLAYED) return "read";
  return undefined;
}

// messages.update carries edits as { message: { editedMessage: { message: <new content> } } }
export function editFromUpdate(update) {
  return fieldsOf(update?.message);
}

// Displayable fields of a message content (edits, decrypted secret messages); null if nothing to show
export function fieldsOf(message) {
  let content = normalizeMessageContent(message);
  // Some edits wrap the new content once more in an edit protocol message
  if (content?.protocolMessage?.editedMessage) content = normalizeMessageContent(content.protocolMessage.editedMessage);
  if (!content) return null;
  const fields = contentFields(content);
  return fields && fields.type !== "unsupported" ? fields : null;
}
