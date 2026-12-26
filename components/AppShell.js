"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Logo from "./Logo";
import UserMenu from "./UserMenu";
import { StatusDot } from "./WhatsAppStatus";
import { useSession } from "@/lib/session";
import { globalNavFor } from "@/lib/nav";
import { overallStatus, useWhatsApp } from "@/lib/whatsapp";

// Top-level pages: header on desktop (logo, menu, overall status, avatar), bottom bar on phones.
// Inside a number's workspace (/n/...) the workspace layout draws its own header and bottom tabs.
export default function AppShell({ children }) {
  const pathname = usePathname();
  const { user, error, refresh } = useSession();

  if (!user) {
    return (
      <div className="grid flex-1 place-items-center px-4">
        {error ? (
          <div className="text-center">
            <p className="text-sm text-red-600">{error}</p>
            <button onClick={refresh} className="btn-ghost mt-2">
              Try again
            </button>
          </div>
        ) : (
          <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand-700 border-t-transparent" />
        )}
      </div>
    );
  }

  if (pathname.startsWith("/n/")) return children;

  const items = globalNavFor(user);
  const isActive = (href) => pathname.startsWith(href);

  return (
    <>
      <header
        className="sticky top-0 z-30 border-b border-zinc-200/70 bg-white/90 backdrop-blur-xl"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:h-16 sm:px-6">
          <Link href="/home" className="shrink-0">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Main">
            {items
              .filter((i) => !i.phoneOnly)
              .map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive(href) ? "page" : undefined}
                  className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ${
                    isActive(href) ? "bg-brand-100 text-brand-700" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  {label}
                </Link>
              ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <OverallStatus />
            <span className="hidden sm:block">
              <UserMenu />
            </span>
          </div>
        </div>
      </header>

      <main className="pb-bottom-nav flex-1 sm:pb-0">{children}</main>

      <BottomBar items={items.filter((i) => !i.notInPhoneBar).map((i) => ({ ...i, active: isActive(i.href) }))} />
    </>
  );
}

// Green / amber / red dot for all my numbers; the tooltip names the ones that are down
function OverallStatus() {
  const { accounts } = useWhatsApp();
  const status = overallStatus(accounts);
  if (!status) return null;
  const down = accounts.filter((a) => a.status !== "connected").map((a) => a.label);
  return (
    <Link
      href="/home"
      title={down.length ? `Not connected: ${down.join(", ")}` : "All WhatsApp numbers connected"}
      className="flex items-center gap-2 rounded-full px-2.5 py-1.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100"
    >
      <StatusDot status={status} className="h-2.5 w-2.5" />
      <span className="hidden sm:inline">
        {accounts.length - down.length}/{accounts.length} connected
      </span>
    </Link>
  );
}

// Phone bottom bar (also used by the workspace with its own tabs)
export function BottomBar({ items }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200/80 bg-white/95 backdrop-blur-xl sm:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="grid h-16" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map(({ href, label, Icon, active }) => (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors active:scale-95 ${
              active ? "text-brand-700" : "text-zinc-500"
            }`}
          >
            <span className={`grid h-8 w-14 place-items-center rounded-full transition ${active ? "bg-brand-100" : ""}`}>
              <Icon size={22} strokeWidth={active ? 2.3 : 1.9} />
            </span>
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
