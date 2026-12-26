import path from "node:path";
import dotenv from "dotenv";

// "node server.js --dev" = development, "node server.js" = production (unless NODE_ENV says otherwise)
process.env.NODE_ENV ||= process.argv.includes("--dev") ? "development" : "production";
// Same files Next.js reads: .env.development or .env.production first, then .env for anything they leave out
dotenv.config({ path: [`.env.${process.env.NODE_ENV}`, ".env"], quiet: true });

const required = ["MONGODB_URI", "JWT_SECRET", "ADMIN_EMAIL", "ADMIN_PASSWORD"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Missing env vars: ${missing.join(", ")} (see .env.example)`);
  process.exit(1);
}

const port = Number(process.env.PORT) || 3000;
const mediaStorage = (process.env.MEDIA_STORAGE || "local").toLowerCase();

export const env = {
  port,
  nodeEnv: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  // Public address of the site (links in alert emails, API docs). No trailing slash.
  appUrl: (process.env.APP_URL || `http://localhost:${port}`).replace(/\/+$/, ""),
  // Where media files are kept: "local" = a folder on this server, "cloudinary" = a Cloudinary account
  media: {
    storage: mediaStorage === "cloudinary" ? "cloudinary" : "local",
    dir: path.resolve(process.env.MEDIA_DIR || "storage/media"),
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
    folder: process.env.CLOUDINARY_FOLDER || "chatwave",
  },
  // Gmail SMTP with an App Password, for alert emails
  smtp: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  admin: {
    email: process.env.ADMIN_EMAIL.toLowerCase().trim(),
    password: process.env.ADMIN_PASSWORD,
    username: (process.env.ADMIN_USERNAME || "admin").toLowerCase().trim(),
    name: process.env.ADMIN_NAME || "Super Admin",
  },
};

if (env.media.storage === "cloudinary" && (!env.cloudinary.cloudName || !env.cloudinary.apiKey || !env.cloudinary.apiSecret)) {
  console.warn("MEDIA_STORAGE=cloudinary but the CLOUDINARY_* values are missing: media can't be saved");
}
