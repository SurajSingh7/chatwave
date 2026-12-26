import mongoose from "mongoose";

// Highest media sizes ChatWave allows (MB); the Settings page can only go lower
export const MEDIA_MAX_MB = { image: 10, video: 30, document: 50 };

// App-wide settings: one document (_id "app")
const settingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "app" },
    alerts: {
      recipients: [{ type: String }], // empty = the Super Admin's email
      disconnected: { type: Boolean, default: true },
      loggedOut: { type: Boolean, default: true },
      failed: { type: Boolean, default: true },
      missed: { type: Boolean, default: true },
    },
    // Limits for media we SEND (inbox replies, queue, API). Incoming media always uses MEDIA_MAX_MB.
    mediaLimitsMb: {
      image: { type: Number, default: 5, min: 1, max: MEDIA_MAX_MB.image },
      video: { type: Number, default: 25, min: 1, max: MEDIA_MAX_MB.video },
      document: { type: Number, default: 25, min: 1, max: MEDIA_MAX_MB.document },
    },
  },
  { timestamps: true, versionKey: false }
);

export default mongoose.model("Settings", settingsSchema);
