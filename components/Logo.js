import { ChatIcon } from "./Icons";

export function LogoMark({ size = "h-10 w-10", iconSize = 22 }) {
  return (
    <span className={`grid ${size} shrink-0 place-items-center rounded-xl bg-brand-700 text-snow`}>
      <ChatIcon size={iconSize} strokeWidth={2.2} />
    </span>
  );
}

export default function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size="h-9 w-9" iconSize={20} />
      <span className="text-lg font-semibold tracking-tight">ChatWave</span>
    </span>
  );
}
