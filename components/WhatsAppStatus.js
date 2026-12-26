import { STATUS_INFO } from "@/lib/whatsapp";

export function StatusDot({ status, className = "h-3 w-3" }) {
  return <span className={`inline-block shrink-0 rounded-full ${className} ${STATUS_INFO[status]?.dot ?? "bg-zinc-300"}`} />;
}
