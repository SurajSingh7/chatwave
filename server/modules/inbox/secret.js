import { createDecipheriv, hkdfSync } from "node:crypto";
import { jidNormalizedUser, proto } from "@whiskeysockets/baileys";

// WhatsApp now sends edits as a "secretEncryptedMessage", encrypted with the original message's
// messageSecret (same scheme as poll votes). Baileys rc14 doesn't decrypt them, so we do it here.
//   key = HKDF-SHA256(messageSecret, info = origMsgId + origSenderJid + editorJid + "Message Edit")
//   AES-256-GCM, the last 16 bytes of the payload are the auth tag.
// Which JID form (phone number or LID) WhatsApp used isn't known up front: every candidate is tried,
// the GCM tag tells which one is right.

const USE_CASE = { 1: "Event Edit", 2: "Message Edit" };

function tryDecrypt(payload, iv, key, aad) {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    if (aad) decipher.setAAD(aad);
    decipher.setAuthTag(payload.subarray(payload.length - 16));
    return Buffer.concat([decipher.update(payload.subarray(0, payload.length - 16)), decipher.final()]);
  } catch {
    return null;
  }
}

const unique = (list) => [...new Set(list.filter(Boolean).map((j) => jidNormalizedUser(j)))];

// Returns the new message content (proto.Message) or null
export function decryptSecretMessage({ msgId, secret, encPayload, encIv, encType, origSenders, editorSenders }) {
  const useCase = USE_CASE[encType];
  if (!useCase || !secret || !encPayload || !encIv) return null;
  const payload = Buffer.from(encPayload);
  const iv = Buffer.from(encIv);

  for (const orig of unique(origSenders)) {
    for (const editor of unique(editorSenders)) {
      const info = Buffer.from(`${msgId}${orig}${editor}${useCase}`);
      const key = Buffer.from(hkdfSync("sha256", Buffer.from(secret, "base64"), Buffer.alloc(0), info, 32));
      for (const aad of [null, Buffer.from(`${msgId}\u0000${editor}`)]) {
        const plain = tryDecrypt(payload, iv, key, aad);
        if (plain) return proto.Message.decode(plain);
      }
    }
  }
  return null;
}
