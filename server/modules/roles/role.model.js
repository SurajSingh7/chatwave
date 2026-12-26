import mongoose from "mongoose";
import { PERMISSION_KEYS } from "./permissions.js";

const roleSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Role name is required"], trim: true, maxlength: 50 },
    permissions: {
      type: [String],
      default: [],
      validate: {
        validator: (list) => list.every((p) => PERMISSION_KEYS.includes(p)),
        message: "Unknown permission",
      },
    },
  },
  { timestamps: true }
);

// "Agent" and "agent" count as the same name
roleSchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

roleSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    return ret;
  },
});

export default mongoose.model("Role", roleSchema);
