import { BufferJSON, downloadMediaMessage } from "@whiskeysockets/baileys";
import { isStorageReady, uploadBuffer } from "../../services/storage.service.js";

const MB = 1024 * 1024;

// Incoming media above these sizes is not downloaded ("too large, open on the phone"). They are the
// "max allowed" limits of DESIGN.md on purpose: what customers send is always shown. The Settings page
// limits only what we send (settings.service.js).
export const MEDIA_LIMITS = {
  image: 10 * MB,
  sticker: 10 * MB,
  video: 30 * MB,
  gif: 30 * MB,
  audio: 16 * MB,
  voice: 16 * MB,
  document: 50 * MB,
};

// Cloudinary keeps audio under "video"; documents as "raw" so the file stays untouched
const RESOURCE_TYPE = { image: "image", sticker: "image", video: "video", gif: "video", audio: "video", voice: "video", document: "raw" };

export function isTooLarge(type, size) {
  return Boolean(size && MEDIA_LIMITS[type] && size > MEDIA_LIMITS[type]);
}

export const encodeRaw = (waMessage) => JSON.stringify(waMessage, BufferJSON.replacer);
export const decodeRaw = (raw) => JSON.parse(raw, BufferJSON.reviver);

// Downloads as a stream so the progress can be shown; onProgress(percent) every ~5 %
async function download(waMessage, { socket, logger, size, onProgress }) {
  // reuploadRequest: asks the phone to upload the file again when WhatsApp's copy expired
  const stream = await downloadMediaMessage(waMessage, "stream", {}, { logger, reuploadRequest: socket?.updateMediaMessage });
  const chunks = [];
  let received = 0;
  let reported = 0;
  for await (const chunk of stream) {
    chunks.push(chunk);
    received += chunk.length;
    if (size && onProgress) {
      const percent = Math.min(99, Math.floor((received / size) * 100));
      if (percent >= reported + 5) {
        reported = percent;
        onProgress(percent);
      }
    }
  }
  return Buffer.concat(chunks);
}

// Downloads the media of a WhatsApp message and stores it on Cloudinary.
// Returns the new media fields ({ status: "ready", url, ... } or a failure status).
// onProgress(percent | "saving") lets the browser show how far it is.
export async function fetchMedia({ socket, waMessage, type, media, accountId, logger, onProgress }) {
  if (!isStorageReady) return { status: "unavailable" };
  if (isTooLarge(type, media?.size)) return { status: "too_large" };
  try {
    const buffer = await download(waMessage, { socket, logger, size: media?.size, onProgress });
    if (isTooLarge(type, buffer.length)) return { status: "too_large" };
    onProgress?.("saving");
    const stored = await uploadBuffer(buffer, {
      subfolder: String(accountId),
      resourceType: RESOURCE_TYPE[type] ?? "raw",
      fileName: type === "document" ? media?.fileName || "file" : undefined,
      mimetype: media?.mimetype,
    });
    return { status: "ready", url: stored.url, publicId: stored.publicId, resourceType: stored.resourceType, size: buffer.length };
  } catch (err) {
    logger?.warn(`Media download failed: ${err.message}`);
    return { status: "failed" };
  }
}
