"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { useWhatsApp } from "@/lib/whatsapp";
import { WorkspaceContext } from "@/lib/workspace";
import { workspaceHref, workspaceTabsFor } from "@/lib/nav";
import { BottomBar } from "@/components/AppShell";
import UserMenu from "@/components/UserMenu";
import Menu, { MenuItem } from "@/components/Menu";
import { StatusDot } from "@/components/WhatsAppStatus";
import { ArrowLeftIcon, ChevronDownIcon } from "@/components/Icons";
import { formatNumber } from "@/components/whatsapp/NumberSetup";

// One number's workspace: header with back + number switcher + tabs (Chats, Queue, Number),
// bottom tabs on phones. The tab pages read the number from WorkspaceContext.
export default function WorkspaceLayout({ children }) {
  const { id } = useParams();
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useSession();
  const { accounts } = useWhatsApp();

  const account = accounts?.find((a) => a.id === id);
  const tabs = workspaceTabsFor(user);
  const currentTab = pathname.split("/")[3] ?? tabs[0]?.path;
  // The inbox fills the screen (its list and messages scroll inside); an open chat hides the phone tabs
  const inChats = currentTab === "chats";
  const chatOpen = inChats && Boolean(pathname.split("/")[4]);

  if (!accounts) {
    return (
      <div className="grid flex-1 place-items-center">
        <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand-700 border-t-transparent" />
      </div>
    );
  }
  if (!account) {
    return (
      <div className="grid flex-1 place-items-center px-4 text-center">
        <div>
          <p className="font-semibold">This WhatsApp number isn&apos;t available</p>
          <p className="mt-1 text-sm text-zinc-500">It was removed, or you don&apos;t have access to it.</p>
          <Link href="/home" className="btn-ghost mt-4 ring-1 ring-zinc-200">
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <WorkspaceContext value={account}>
      <div className={inChats ? "flex h-dvh flex-col overflow-hidden" : "contents"}>
        <header
          className="sticky top-0 z-30 border-b border-zinc-200/70 bg-white/90 backdrop-blur-xl"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-2 sm:h-16 sm:gap-4 sm:px-6">
            <Link href="/home" aria-label="All numbers" title="All numbers" className="btn-ghost h-10 w-10 shrink-0 px-0">
              <ArrowLeftIcon size={22} />
            </Link>

            <Menu
              label="Switch number"
              align="left"
              className="flex min-w-0 items-center gap-2 rounded-xl px-2 py-1.5 transition hover:bg-zinc-100"
              trigger={
                <>
                  <StatusDot status={account.status} className="h-2.5 w-2.5" />
                  <span className="truncate text-base font-semibold">{account.label}</span>
                  <ChevronDownIcon size={18} className="shrink-0 text-zinc-400" />
                </>
              }
            >
              {(close) =>
                accounts.map((a) => (
                  <MenuItem
                    key={a.id}
                    onClick={() => {
                      close();
                      if (a.id !== account.id) router.push(workspaceHref(a.id, currentTab));
                    }}
                  >
                    <StatusDot status={a.status} className="h-2.5 w-2.5" />
                    <span className={`truncate ${a.id === account.id ? "font-bold text-brand-700" : ""}`}>{a.label}</span>
                    <span className="ml-auto pl-3 text-xs font-normal text-zinc-400">{formatNumber(a.account?.number)}</span>
                  </MenuItem>
                ))
              }
            </Menu>

            <span className="hidden text-sm text-zinc-500 lg:inline">{formatNumber(account.account?.number)}</span>

            <nav className="ml-auto hidden items-center gap-1 sm:flex" aria-label="Number">
              {tabs.map(({ path, label }) => (
                <Link
                  key={path}
                  href={workspaceHref(account.id, path)}
                  aria-current={currentTab === path ? "page" : undefined}
                  className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ${
                    currentTab === path ? "bg-brand-100 text-brand-700" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  {label}
                </Link>
              ))}
            </nav>
            <span className="ml-auto hidden sm:ml-2 sm:block">
              <UserMenu />
            </span>
          </div>
        </header>

        <main className={inChats ? `min-h-0 flex-1 ${chatOpen ? "" : "pb-bottom-nav sm:pb-0"}` : "pb-bottom-nav flex-1 sm:pb-0"}>{children}</main>
      </div>

      {tabs.length > 0 && !chatOpen && (
        <BottomBar
          items={tabs.map((t) => ({ href: workspaceHref(account.id, t.path), label: t.label, Icon: t.Icon, active: currentTab === t.path }))}
        />
      )}
    </WorkspaceContext>
  );
}
