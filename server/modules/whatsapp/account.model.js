import mongoose from "mongoose";

// One connected (or to-be-connected) WhatsApp number. The live connection status is kept in memory
// by whatsapp.service.js; this document keeps what must survive a restart.
const waAccountSchema = new mongoose.Schema(
  {
    label: { type: String, required: [true, "Label is required"], trim: true, maxlength: 40 },
    number: { type: String, default: null }, // digits with country code, set once linked
    name: { type: String, default: null }, // WhatsApp profile name
    connectedAt: { type: Date, default: null },
    // Opening a chat in ChatWave sends blue ticks to the sender (and marks it read on the phone)
    sendReadReceipts: { type: Boolean, default: true },
    // Send queue of this number
    queue: {
      paused: { type: Boolean, default: false },
      gapSeconds: { type: Number, default: 5, min: 1, max: 3600 }, // fixed wait between two sends
      retryMinutes: { type: [Number], default: [1, 5, 15] }, // one retry per entry, after that many minutes
      missedAfterMinutes: { type: Number, default: 30, min: 1, max: 10080 }, // later than this = "missed"
      missedMode: { type: String, enum: ["first", "after", "ask"], default: "first" },
    },
  },
  { timestamps: true }
);

// The same number can't be linked twice
waAccountSchema.index({ number: 1 }, { unique: true, partialFilterExpression: { number: { $type: "string" } } });

waAccountSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    return ret;
  },
});

export default mongoose.model("WaAccount", waAccountSchema);
