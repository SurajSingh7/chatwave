// Initials in a colored circle (color picked from the name, so it stays the same)
const COLORS = ["bg-brand-700", "bg-sky-600", "bg-violet-600", "bg-amber-600", "bg-rose-600", "bg-teal-600", "bg-indigo-600"];

export default function Avatar({ name = "", size = "h-11 w-11 text-sm" }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
  const hash = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);

  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-semibold text-snow ${size} ${COLORS[hash % COLORS.length]}`}>
      {initials || "?"}
    </span>
  );
}
