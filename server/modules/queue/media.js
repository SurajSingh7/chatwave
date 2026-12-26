// Shared by the dashboard queue and the public API

// File mimetype → WhatsApp media kind
export const mediaTypeOf = (mimetype = "") =>
  mimetype.startsWith("image/") && mimetype !== "image/gif"
    ? "image"
    : mimetype.startsWith("video/")
      ? "video"
      : mimetype.startsWith("audio/")
        ? "audio"
        : "document";

// Cloudinary resource type per kind (audio lives under "video", documents stay untouched as "raw")
export const RESOURCE_TYPE = { image: "image", video: "video", audio: "video", document: "raw" };
