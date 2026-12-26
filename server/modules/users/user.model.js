import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Name is required"], trim: true, maxlength: 80 },
    username: {
      type: String,
      required: [true, "Username is required"],
      lowercase: true,
      trim: true,
      match: [/^[a-z0-9._]{3,30}$/, "Username: 3-30 characters, only letters, numbers, dot and underscore"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email"],
    },
    passwordHash: { type: String, required: true },
    role: { type: mongoose.Schema.Types.ObjectId, ref: "Role", default: null },
    // WhatsApp numbers this user may use (inbox, queue). Super Admin: all, this list is ignored.
    waAccounts: [{ type: mongoose.Schema.Types.ObjectId, ref: "WaAccount" }],
    isSuperAdmin: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    // Bumped on password change / reset / disable: every old login token stops working
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.index({ username: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true });

userSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.passwordHash;
    delete ret.tokenVersion;
    return ret;
  },
});

export default mongoose.model("User", userSchema);
