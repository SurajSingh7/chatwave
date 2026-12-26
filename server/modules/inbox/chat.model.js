import mongoose from "mongoose";

// One conversation of one WhatsApp number: a person or a group.
// jid is the phone-number JID ("919876543210@s.whatsapp.net") whenever WhatsApp told us the number;
// until then a person may be known only by a LID ("…@lid"), which is replaced once the number arrives.
const chatSchema = new mongoose.Schema(
  {
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: "WaAccount", required: true },
    jid: { type: String, required: true },
    lid: { type: String, default: null },
    type: { type: String, enum: ["individual", "group"], required: true },
    name: { type: String, default: null },
    phone: { type: String, default: null }, // digits with country code (individuals)
    lastMessage: {
      preview: String,
      fromMe: Boolean,
      senderName: String,
      at: Date,
    },
    lastMessageAt: { type: Date, default: null },
    unreadCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

chatSchema.index({ accountId: 1, jid: 1 }, { unique: true });
chatSchema.index({ accountId: 1, lid: 1 });
chatSchema.index({ accountId: 1, lastMessageAt: -1 });

chatSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.jid; // WhatsApp/library ids never leave the backend
    delete ret.lid;
    return ret;
  },
});

export default mongoose.model("Chat", chatSchema);
