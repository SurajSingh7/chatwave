import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../config/env.js";

// Media files (incoming WhatsApp media, files sent from ChatWave), kept either
//   - "local":      in env.media.dir on this server, served at /media/<number-id>/<file>
//   - "cloudinary": in a Cloudinary account (folder env.cloudinary.folder)
// Files are only ever deleted one by one, by their exact id.

const { cloudName, apiKey, apiSecret, folder } = env.cloudinary;
const useCloudinary = env.media.storage === "cloudinary";
if (useCloudinary) cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

export const MEDIA_ROUTE = "/media";

// false only when Cloudinary is chosen but not configured
export const isStorageReady = useCloudinary ? Boolean(cloudName && apiKey && apiSecret) : true;

const safeName = (name) => name.replace(/[^\w.-]+/g, "_").slice(-80);

// File extension for local files, so the browser gets the right content type (video / audio need it)
const EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/3gpp": "3gp",
  "video/quicktime": "mov",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/amr": "amr",
  "application/pdf": "pdf",
};
function extensionOf(mimetype, fileName) {
  const fromName = /\.([a-z0-9]{1,8})$/i.exec(fileName ?? "")?.[1];
  return fromName ?? EXT[(mimetype ?? "").split(";")[0].trim()] ?? null;
}

// Saves a file. resourceType: "image" | "video" (also audio) | "raw" (documents).
// Returns { url, publicId, resourceType }; publicId is what deleteAsset() needs.
export async function uploadBuffer(buffer, { subfolder, resourceType, fileName, mimetype }) {
  if (useCloudinary) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: `${folder}/${subfolder}`,
          resource_type: resourceType,
          // Documents keep their file name (and extension, needed for "raw" files)
          ...(fileName ? { public_id: `${Date.now()}-${safeName(fileName)}` } : {}),
        },
        (err, result) => (err ? reject(err) : resolve({ url: result.secure_url, publicId: result.public_id, resourceType: result.resource_type }))
      );
      stream.end(buffer);
    });
  }

  // Local: a random, unguessable name (+ the original name for documents) with the right extension
  const dir = path.join(env.media.dir, String(subfolder));
  await fs.mkdir(dir, { recursive: true });
  const ext = extensionOf(mimetype, fileName);
  const base = `${randomBytes(16).toString("hex")}${fileName ? `-${safeName(fileName)}` : ""}`;
  const name = ext && !base.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? `${base}.${ext}` : base;
  await fs.writeFile(path.join(dir, name), buffer);
  const publicId = `${subfolder}/${name}`;
  return { url: `${MEDIA_ROUTE}/${publicId}`, publicId, resourceType };
}

// Deletes one file by its exact id (never by prefix)
export async function deleteAsset(publicId, resourceType) {
  if (!publicId) return;
  if (useCloudinary) {
    if (!isStorageReady) return;
    await cloudinary.uploader.destroy(publicId, { resource_type: resourceType || "image", invalidate: true });
    return;
  }
  const file = path.resolve(env.media.dir, publicId);
  if (!file.startsWith(env.media.dir + path.sep)) return; // stay inside the media folder
  await fs.rm(file, { force: true });
}

// What Baileys should read when sending a stored file: a URL (Cloudinary) or the file on disk (local)
export function sendableMedia(media) {
  if (!useCloudinary && media?.publicId) return { url: path.resolve(env.media.dir, media.publicId) };
  return { url: media.url };
}
