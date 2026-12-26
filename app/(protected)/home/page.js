"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { STATUS_INFO, useWhatsApp } from "@/lib/whatsapp";
import { useSession } from "@/lib/session";
import { workspaceHref, workspaceTabsFor } from "@/lib/nav";
import PageHeader, { Page } from "@/components/PageHeader";
import Menu, { MenuItem } from "@/components/Menu";
import { StatusDot } from "@/components/WhatsAppStatus";
import { ChevronRightIcon, MoreIcon, PhoneLinkIcon, PlusIcon } from "@/components/Icons";
import { LabelSheet, NumberConfirm, formatNumber } from "@/components/whatsapp/NumberSetup";

const TABS = [
  { key: "all", label: "All", match: () => true },
  { key: "connected", label: "Connected", match: (a) => a.status === "connected" },
  { key: "down", label: "Not connected", match: (a) => a.status !== "connected" },
];

export default function HomePage() {
  const router = useRouter();
  const { user, can } = useSession();
  const { accounts } = useWhatsApp();
  const [tab, setTab] = useState("all");
  const [labelSheet, setLabelSheet] = useState(null); // null = closed, {} = add, account = rename
  const [confirm, setConfirm] = useState(null); // { account, kind: "logout" | "remove" }

  const manager = can("connection.manage");
  const firstTab = workspaceTabsFor(user)[0]?.path;
  // Only one number and nothing to manage here: go straight into it
  const single = !manager && accounts?.length === 1 && firstTab ? accounts[0] : null;

  useEffect(() => {
    if (single) router.replace(workspaceHref(single.id, firstTab));
  }, [single, firstTab, router]);

  if (!accounts || single) {
    return (
      <Page>
        <div className="card h-48 animate-pulse" />
      </Page>
    );
  }

  const shown = accounts.filter(TABS.find((t) => t.key === tab).match);

  return (
    <Page>
      <PageHeader
        title="WhatsApp numbers"
        subtitle={manager ? "Open a number to see its chats and queue" : "Your WhatsApp numbers"}
        action={
          manager && (
            <button onClick={() => setLabelSheet({})} className="btn-primary">
              <PlusIcon size={18} strokeWidth={2.4} />
              <span className="hidden sm:inline">Add number</span>
              <span className="sm:hidden">Add</span>
            </button>
          )
        }
      />

      {accounts.length === 0 ? (
        <EmptyState manager={manager} onAdd={() => setLabelSheet({})} />
      ) : (
        <>
          <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4" role="tablist">
            {TABS.map((t) => {
              const count = accounts.filter(t.match).length;
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.key)}
                  className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
                    active ? "bg-brand-700 text-snow" : "bg-white text-zinc-600 ring-1 ring-zinc-200 hover:text-zinc-900"
                  }`}
                >
                  {t.label}
                  <span className={`rounded-full px-1.5 text-xs ${active ? "bg-white/20" : "bg-zinc-100 text-zinc-500"}`}>{count}</span>
                </button>
              );
            })}
          </div>

          {shown.length === 0 ? (
            <div className="card px-6 py-10 text-center text-sm text-zinc-500">
              {tab === "connected" ? "No number is connected right now." : "All numbers are connected. 🎉"}
            </div>
          ) : (
            <ul className="card divide-y divide-zinc-100">
              {/* Column titles: laptop only, phones show compact rows */}
              <li aria-hidden className={`${ROW_GRID} hidden px-5 py-3 text-xs font-semibold tracking-wide text-zinc-500 uppercase md:grid`}>
                <span>Number</span>
                <span>Phone</span>
                <span>WhatsApp name</span>
                <span>Status</span>
                <span className="w-44" />
              </li>
              {shown.map((account) => (
                <NumberRow
                  key={account.id}
                  account={account}
                  manager={manager}
                  openHref={firstTab ? workspaceHref(account.id, firstTab) : null}
                  onRename={() => setLabelSheet(account)}
                  onConfirm={(kind) => setConfirm({ account, kind })}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {labelSheet && (
        <LabelSheet
          account={labelSheet.id ? labelSheet : null}
          onClose={() => setLabelSheet(null)}
          // A new number: go straight to linking it
          onDone={(saved) => !labelSheet.id && router.push(workspaceHref(saved.id, "number"))}
        />
      )}
      {confirm && <NumberConfirm account={confirm.account} kind={confirm.kind} onClose={() => setConfirm(null)} />}
    </Page>
  );
}

// Laptop: Number | Phone | WhatsApp name | Status | actions. Phones: icon + label + one detail line + actions.
const ROW_GRID = "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto] md:gap-4";

function NumberRow({ account, manager, openHref, onRename, onConfirm }) {
  const connected = account.status === "connected";
  const linkHref = workspaceHref(account.id, "number");
  const statusLabel = account.account || connected ? STATUS_INFO[account.status]?.label : "Not linked";

  return (
    <li className={`${ROW_GRID} flex items-center gap-3 px-4 py-3.5 md:grid md:px-5`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700">
          <PhoneLinkIcon size={22} />
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2">
            <span className="truncate font-semibold">{account.label}</span>
            <StatusDot status={account.status} className="h-2.5 w-2.5 md:hidden" />
          </p>
          <p className="truncate text-sm text-zinc-500 md:hidden">
            {account.account ? (
              <>
                {formatNumber(account.account.number)}
                {account.account.name && ` · ${account.account.name}`}
              </>
            ) : (
              "Not linked yet"
            )}
          </p>
        </div>
      </div>

      <span className="hidden truncate text-sm font-medium md:block">{formatNumber(account.account?.number)}</span>
      <span className="hidden truncate text-sm text-zinc-600 md:block">{account.account?.name || "—"}</span>
      <span className="hidden items-center gap-2 text-sm text-zinc-600 md:flex">
        <StatusDot status={account.status} className="h-2.5 w-2.5" />
        {statusLabel}
      </span>

      <div className="flex shrink-0 items-center justify-end gap-1 md:w-44">
        {manager && !connected && account.status !== "connecting" ? (
          <Link href={linkHref} className="btn-primary shrink-0">
            Connect
          </Link>
        ) : (
          openHref && (
            <Link href={openHref} className="btn-ghost shrink-0 font-semibold text-brand-700 ring-1 ring-zinc-200">
              Open
              <ChevronRightIcon size={18} />
            </Link>
          )
        )}

        {manager && (
          <Menu label={`More for ${account.label}`} className="btn-ghost -mr-2 h-10 w-10 px-0" trigger={<MoreIcon size={20} />}>
            {(close) => (
              <>
                {openHref && !connected && <MenuItem href={openHref}>Open</MenuItem>}
                <MenuItem
                  onClick={() => {
                    close();
                    onRename();
                  }}
                >
                  Rename
                </MenuItem>
                {connected && (
                  <MenuItem
                    danger
                    onClick={() => {
                      close();
                      onConfirm("logout");
                    }}
                  >
                    Log out
                  </MenuItem>
                )}
                <MenuItem
                  danger
                  onClick={() => {
                    close();
                    onConfirm("remove");
                  }}
                >
                  Remove
                </MenuItem>
              </>
            )}
          </Menu>
        )}
      </div>
    </li>
  );
}

function EmptyState({ manager, onAdd }) {
  return (
    <div className="card px-6 py-12 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-100 text-brand-700">
        <PhoneLinkIcon />
      </span>
      <p className="mt-4 font-semibold">No WhatsApp number yet</p>
      <p className="mt-1 text-sm text-zinc-500">
        {manager ? "Add a number, then link it with a QR code or a pairing code." : "Ask an admin to give you access to a number."}
      </p>
      {manager && (
        <button onClick={onAdd} className="btn-primary mt-5">
          Add number
        </button>
      )}
    </div>
  );
}
