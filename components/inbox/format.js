import { formatNumber } from "@/components/whatsapp/NumberSetup";

const IST = "Asia/Kolkata";
const dayKey = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: IST }); // YYYY-MM-DD in IST

export function chatName(chat) {
  return chat.name || (chat.phone ? formatNumber(chat.phone) : chat.type === "group" ? "Group" : "Unknown");
}

export function formatTime(value) {
  return new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: IST });
}

// Chat list: time today, "Yesterday", weekday this week, else date
export function formatListTime(value) {
  if (!value) return "";
  const now = new Date();
  const key = dayKey(value);
  if (key === dayKey(now)) return formatTime(value);
  if (key === dayKey(now.getTime() - 86400000)) return "Yesterday";
  if (now - new Date(value) < 6 * 86400000) return new Date(value).toLocaleDateString("en-IN", { weekday: "long", timeZone: IST });
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit", timeZone: IST });
}

// Divider between days in a conversation
export function dayLabel(value) {
  const now = new Date();
  const key = dayKey(value);
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(now.getTime() - 86400000)) return "Yesterday";
  return new Date(value).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: IST });
}

export const sameDay = (a, b) => dayKey(a) === dayKey(b);

export function formatSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(seconds) {
  if (!seconds) return "";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Same color for the same group member every time
const NAME_COLORS = ["text-sky-700", "text-violet-700", "text-amber-700", "text-rose-700", "text-teal-700", "text-indigo-700", "text-orange-700"];
export function nameColor(key = "") {
  const hash = [...key].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return NAME_COLORS[hash % NAME_COLORS.length];
}

// Smaller, auto-format version of a Cloudinary image for the bubble
export function imagePreviewUrl(url) {
  return url?.includes("/image/upload/") ? url.replace("/image/upload/", "/image/upload/w_640,c_limit,q_auto,f_auto/") : url;
}

// Download link that keeps the file name (local media: ?download=1, Cloudinary: fl_attachment)
export function downloadUrl(url) {
  if (url?.startsWith("/media/")) return `${url}?download=1`;
  return url?.includes("/upload/") ? url.replace("/upload/", "/upload/fl_attachment/") : url;
}

const TYPE_LABEL = {
  image: "📷 Photo",
  video: "🎥 Video",
  gif: "GIF",
  audio: "🎵 Audio",
  voice: "🎤 Voice message",
  document: "📄 Document",
  sticker: "Sticker",
  location: "📍 Location",
  contact: "👤 Contact",
  poll: "📊 Poll",
};

// One-line summary of a message (reply bar)
export function messagePreview(m) {
  if (m.type === "text") return m.text;
  const label = m.type === "document" && m.media?.fileName ? `📄 ${m.media.fileName}` : (TYPE_LABEL[m.type] ?? "Message");
  return m.text ? `${label}: ${m.text}` : label;
}

// What the user may still do with an own message (WhatsApp's time limits)
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000;
