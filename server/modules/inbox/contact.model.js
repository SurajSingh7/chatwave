import mongoose from "mongoose";

// Names WhatsApp tells us about, per number: "name" = saved in the phone's address book,
// "notify" = the person's own WhatsApp name. Keyed by phone-number JID or LID.
const contactSchema = new mongoose.Schema(
  {
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: "WaAccount", required: true },
    jid: { type: String, required: true },
    name: { type: String, default: null },
    notify: { type: String, default: null },
  },
  { timestamps: true }
);

contactSchema.index({ accountId: 1, jid: 1 }, { unique: true });

export default mongoose.model("Contact", contactSchema);
