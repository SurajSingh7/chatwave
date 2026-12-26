import { formatNumber } from "@/components/whatsapp/NumberSetup";

export const QUEUE_LABEL = { priority: "⚡ Priority", next: "📋 Up next", hold: "⏸ On hold" };

export const TABS = [
  { key: "priority", label: "⚡ Priority" },
  { key: "next", label: "📋 Up next" },
  { key: "hold", label: "⏸ On hold" },
  { key: "missed", label: "⚠ Missed" },
  { key: "sent", label: "✓ Sent" },
  { key: "failed", label: "✕ Failed" },
];

const IST = "Asia/Kolkata";

// Date → "2026-10-08T10:00" in IST, for <input type="datetime-local">
export function toIstInput(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function formatWhen(value) {
  if (!value) return "";
  const d = new Date(value);
  const today = d.toLocaleDateString("en-CA", { timeZone: IST }) === new Date().toLocaleDateString("en-CA", { timeZone: IST });
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: IST });
  return today ? time : `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: IST })}, ${time}`;
}

export function recipientName(item) {
  return item.to?.name || (item.to?.phone ? formatNumber(item.to.phone) : "Unknown");
}

export function contentPreview(item) {
  const { type, text, media } = item.content ?? {};
  const label = { image: "📷 Photo", video: "🎥 Video", audio: "🎵 Audio", document: `📄 ${media?.fileName || "Document"}` }[type];
  if (!label) return text;
  return text ? `${label}: ${text}` : label;
}

export const STATUS_CHIP = {
  queued: "bg-zinc-100 text-zinc-600",
  sending: "bg-amber-50 text-amber-700",
  sent: "bg-zinc-100 text-zinc-600",
  delivered: "bg-sky-50 text-sky-700",
  read: "bg-brand-100 text-brand-800",
  failed: "bg-red-50 text-red-600",
  missed: "bg-amber-50 text-amber-700",
  cancelled: "bg-zinc-100 text-zinc-500",
};
