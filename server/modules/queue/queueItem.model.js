import mongoose from "mongoose";

export const QUEUES = ["priority", "next", "hold"];
export const ITEM_STATUSES = ["queued", "sending", "sent", "delivered", "read", "failed", "missed", "cancelled"];
export const DONE_STATUSES = ["sent", "delivered", "read"];

// One message waiting in (or gone through) the send queue of a number
const queueItemSchema = new mongoose.Schema(
  {
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: "WaAccount", required: true },
    source: { type: String, enum: ["dashboard", "api"], default: "dashboard" },

    // Recipient: a chat of this number (people and groups) or a phone number without a chat yet
    to: {
      chat: { type: mongoose.Schema.Types.ObjectId, ref: "Chat", default: null },
      phone: { type: String, default: null }, // digits with country code
      name: { type: String, default: null }, // shown in the list
      isGroup: { type: Boolean, default: false },
    },

    content: {
      type: { type: String, enum: ["text", "image", "video", "audio", "document"], default: "text" },
      text: { type: String, default: "" },
      media: {
        url: String, // stored on Cloudinary when scheduled, WhatsApp fetches it from there
        publicId: String,
        resourceType: String,
        mimetype: String,
        fileName: String,
        size: Number,
      },
    },

    queue: { type: String, enum: QUEUES, default: "next" },
    order: { type: Number, default: 0 }, // position inside its queue (lower = sooner)
    sendAt: { type: Date, default: null }, // null = as soon as possible

    status: { type: String, enum: ITEM_STATUSES, default: "queued" },
    wasMissed: { type: Boolean, default: false },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: null }, // retry wait
    lastError: { type: String, default: null },
    history: [{ _id: false, at: Date, status: String, note: String }],

    waId: { type: String, default: null }, // WhatsApp message id once sent
    message: { type: mongoose.Schema.Types.ObjectId, ref: "Message", default: null },
    sentAt: Date,
    deliveredAt: Date,
    readAt: Date,

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    createdByName: String,
    apiKey: { type: mongoose.Schema.Types.ObjectId, ref: "ApiKey", default: null },
    apiRequest: { type: mongoose.Schema.Types.Mixed, default: undefined }, // what the API client sent (no file bytes)
    idempotencyKey: { type: String, default: undefined }, // per API key: the same key twice = the same message
  },
  { timestamps: true }
);

queueItemSchema.index({ accountId: 1, status: 1, queue: 1, order: 1 });
queueItemSchema.index({ accountId: 1, waId: 1 });
queueItemSchema.index({ source: 1, status: 1, sentAt: 1 });
queueItemSchema.index({ apiKey: 1, createdAt: -1 });
queueItemSchema.index({ apiKey: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } });

queueItemSchema.methods.log = function log(status, note) {
  this.history.push({ at: new Date(), status, note });
};

queueItemSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    if (ret.content?.media) delete ret.content.media.publicId;
    return ret;
  },
});

export default mongoose.model("QueueItem", queueItemSchema);
