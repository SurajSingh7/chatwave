import Settings, { MEDIA_MAX_MB } from "./settings.model.js";
import { env } from "../../config/env.js";
import { HttpError } from "../../utils/httpError.js";

const MB = 1024 * 1024;
let cache = null; // the settings document, kept in memory (read on every send)

export async function loadSettings() {
  cache = (await Settings.findById("app")) ?? (await Settings.create({ _id: "app" }));
  return cache;
}

export function getSettings() {
  if (!cache) throw new Error("Settings not loaded yet");
  return cache;
}

// Who gets the alert emails
export function alertRecipients() {
  const list = getSettings().alerts.recipients;
  return list.length ? list : [env.admin.email];
}

// Outgoing media limit for a kind (audio counts like video, stickers like images)
export function sendLimitBytes(type) {
  const mb = getSettings().mediaLimitsMb;
  const limit = { image: mb.image, sticker: mb.image, video: mb.video, gif: mb.video, audio: mb.video, document: mb.document }[type];
  return (limit ?? mb.document) * MB;
}

export function isTooLargeToSend(type, size) {
  return Boolean(size && size > sendLimitBytes(type));
}

export function tooLargeMessage(type) {
  return `This ${type === "image" ? "photo" : type} is too big to send (limit ${sendLimitBytes(type) / MB} MB, see Settings)`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function updateSettings({ alerts, mediaLimitsMb }) {
  const doc = getSettings();
  if (alerts) {
    if (alerts.recipients !== undefined) {
      const list = [...new Set((alerts.recipients ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
      const bad = list.find((e) => !EMAIL.test(e));
      if (bad) throw new HttpError(400, `${bad} is not an email address`);
      if (list.length > 20) throw new HttpError(400, "Up to 20 email addresses");
      doc.alerts.recipients = list;
    }
    for (const k of ["disconnected", "loggedOut", "failed", "missed"]) if (alerts[k] !== undefined) doc.alerts[k] = Boolean(alerts[k]);
  }
  if (mediaLimitsMb) {
    for (const [k, max] of Object.entries(MEDIA_MAX_MB)) {
      if (mediaLimitsMb[k] === undefined) continue;
      const n = Number(mediaLimitsMb[k]);
      if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, `${k} limit must be a whole number from 1 to ${max} MB`);
      doc.mediaLimitsMb[k] = n;
    }
  }
  await doc.save();
  return doc;
}

export { MEDIA_MAX_MB };
