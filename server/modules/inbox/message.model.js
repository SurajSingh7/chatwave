import mongoose from "mongoose";

export const MESSAGE_TYPES = ["text", "image", "video", "gif", "audio", "voice", "document", "sticker", "location", "contact", "poll", "unsupported"];

const mediaSchema = new mongoose.Schema(
  {
    // ready: on Cloudinary | pending: history media, load on request | downloading | too_large | failed | unavailable
    status: { type: String, default: "pending" },
    url: String,
    publicId: String, // exact Cloudinary public_id (deletes only ever by this id)
    resourceType: String,
    mimetype: String,
    fileName: String,
    size: Number,
    seconds: Number,
    width: Number,
    height: Number,
    thumbnail: String, // small inline preview (data: URL) sent by WhatsApp
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: "WaAccount", required: true },
    chat: { type: mongoose.Schema.Types.ObjectId, ref: "Chat", required: true },
    waId: { type: String, required: true },
    // Original Baileys key (needed for read receipts and media re-download); never sent to the browser
    key: { remoteJid: String, fromMe: Boolean, id: String, participant: String },
    fromMe: { type: Boolean, default: false },
    sender: { phone: String, name: String }, // who wrote it (groups / incoming)
    type: { type: String, enum: MESSAGE_TYPES, default: "text" },
    text: { type: String, default: "" },
    media: { type: mediaSchema, default: undefined },
    mediaRaw: { type: String, select: false }, // BufferJSON of the WhatsApp message, for downloading later
    secret: { type: String, select: false }, // messageSecret (base64): decrypts later edits of this message
    location: { lat: Number, lng: Number, name: String },
    contact: { name: String, phone: String },
    quoted: { waId: String, preview: String, senderName: String, fromMe: Boolean },
    reactions: [{ _id: false, by: String, byName: String, emoji: String }],
    status: { type: String, enum: ["pending", "sent", "delivered", "read", "failed"], default: undefined }, // own messages
    edited: { type: Boolean, default: false },
    deleted: { type: Boolean, default: false },
    readByUs: { type: Boolean, default: false }, // incoming: a read receipt was sent / chat was opened
    source: { type: String, enum: ["live", "history"], default: "live" },
    // Sent from ChatWave: which dashboard user (shown on the dashboard only, never to the customer)
    sentByUser: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    sentByName: { type: String, default: undefined },
    timestamp: { type: Date, required: true },
  },
  { timestamps: true }
);

messageSchema.index({ accountId: 1, chat: 1, waId: 1 }, { unique: true });
messageSchema.index({ chat: 1, timestamp: -1 });
messageSchema.index({ accountId: 1, waId: 1 });

messageSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.key;
    delete ret.mediaRaw;
    delete ret.secret;
    if (ret.media) delete ret.media.publicId;
    return ret;
  },
});

export default mongoose.model("Message", messageSchema);
