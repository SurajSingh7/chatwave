import mongoose from "mongoose";

const KEEP_DAYS = 90;

// Audit log of the public API: one entry per request (also failed ones, e.g. a wrong key).
// Entries older than 90 days are removed by MongoDB (TTL index). The messages themselves are kept
// forever in the queue (QueueItem, source "api").
const apiLogSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  key: { type: mongoose.Schema.Types.ObjectId, ref: "ApiKey", default: null },
  keyName: String,
  ip: String,
  method: String,
  path: String,
  status: Number,
  code: String, // error code, if any
  item: { type: mongoose.Schema.Types.ObjectId, ref: "QueueItem", default: null },
  ms: Number,
});

apiLogSchema.index({ at: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60 });
apiLogSchema.index({ key: 1, at: -1 });

apiLogSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    return ret;
  },
});

export default mongoose.model("ApiLog", apiLogSchema);
