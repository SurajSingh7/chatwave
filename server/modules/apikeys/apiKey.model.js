import mongoose from "mongoose";

// A key other apps use to call the public API (/v1). The secret itself is never stored, only its
// SHA-256 hash; the dashboard shows the prefix ("cw_live_ab12…") to tell keys apart.
const apiKeySchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Name is required"], trim: true, maxlength: 60 },
    prefix: { type: String, required: true },
    hash: { type: String, required: true, unique: true, select: false },

    accounts: [{ type: mongoose.Schema.Types.ObjectId, ref: "WaAccount" }], // numbers it may send from
    defaultAccount: { type: mongoose.Schema.Types.ObjectId, ref: "WaAccount", default: null }, // when "from" is left out

    scopes: {
      individuals: { type: Boolean, default: true },
      groups: { type: Boolean, default: false },
      media: { type: Boolean, default: true },
      priority: { type: Boolean, default: false },
    },
    groups: [{ type: mongoose.Schema.Types.ObjectId, ref: "Chat" }], // group chats it may send to
    individualsMode: { type: String, enum: ["any", "allowlist"], default: "any" },
    individuals: [{ type: String }], // phone numbers (digits) when allowlist

    rateLimit: {
      perMinute: { type: Number, default: 60, min: 1, max: 100000 },
      perDay: { type: Number, default: 5000, min: 1, max: 10000000 },
    },
    ipWhitelist: [{ type: String }], // empty = any IP
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    lastUsedAt: { type: Date, default: null },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    createdByName: String,
  },
  { timestamps: true }
);

apiKeySchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.hash;
    return ret;
  },
});

export default mongoose.model("ApiKey", apiKeySchema);
