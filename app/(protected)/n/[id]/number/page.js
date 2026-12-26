"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { STATUS_INFO, useWhatsApp } from "@/lib/whatsapp";
import { useWorkspaceAccount } from "@/lib/workspace";
import PageHeader, { Page } from "@/components/PageHeader";
import RequirePermission from "@/components/RequirePermission";
import { StatusDot } from "@/components/WhatsAppStatus";
import QueueSettings from "@/components/queue/QueueSettings";
import { LabelSheet, LinkPanel, NumberConfirm, accountPath, formatNumber } from "@/components/whatsapp/NumberSetup";

function formatDate(value) {
  return new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
}

export default function NumberPage() {
  return (
    <RequirePermission permission="connection.manage">
      <NumberSettings />
    </RequirePermission>
  );
}

// The number's connection: status, link (QR / pairing code), rename, log out, remove
function NumberSettings() {
  const router = useRouter();
  const account = useWorkspaceAccount();
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(null); // "logout" | "remove"
  const connected = account.status === "connected";

  return (
    <Page>
      <PageHeader title="Number" subtitle="Link, log out or remove this WhatsApp number" />

      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusDot status={account.status} className="h-3.5 w-3.5" />
          <p className="text-lg font-semibold">{STATUS_INFO[account.status]?.label ?? account.status}</p>
        </div>

        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-zinc-500">Label</dt>
            <dd className="font-semibold">{account.label}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Number</dt>
            <dd className="font-semibold">{formatNumber(account.account?.number)}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">WhatsApp name</dt>
            <dd className="font-semibold">{account.account?.name || "—"}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Connected since</dt>
            <dd className="font-semibold">{connected && account.connectedAt ? formatDate(account.connectedAt) : "—"}</dd>
          </div>
        </dl>

        {account.status === "connecting" && <p className="mt-3 text-sm text-zinc-500">Talking to WhatsApp. This takes a few seconds.</p>}
        {account.lastError && !connected && <p className="mt-3 text-sm text-red-600">{account.lastError}</p>}

        <LinkPanel account={account} />
      </div>

      <ReadReceiptsSetting account={account} />
      <QueueSettings account={account} />

      <div className="card mt-4 divide-y divide-zinc-100">
        <Action title="Rename" text="Change the label used inside ChatWave." onClick={() => setRenaming(true)} label="Rename" />
        {connected && (
          <Action
            title="Log out"
            text="Unlink ChatWave from this phone. You can link it again later."
            onClick={() => setConfirm("logout")}
            label="Log out"
            danger
          />
        )}
        <Action
          title="Remove number"
          text="Log out and delete this number from ChatWave. Users lose access to it."
          onClick={() => setConfirm("remove")}
          label="Remove"
          danger
        />
      </div>

      {renaming && <LabelSheet account={account} onClose={() => setRenaming(false)} />}
      {confirm && (
        <NumberConfirm account={account} kind={confirm} onClose={() => setConfirm(null)} onRemoved={() => router.replace("/home")} />
      )}
    </Page>
  );
}

function Action({ title, text, label, onClick, danger = false }) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-zinc-500">{text}</p>
      </div>
      <button onClick={onClick} className={`${danger ? "btn-danger" : "btn-ghost"} shrink-0 ring-1 ring-zinc-200`}>
        {label}
      </button>
    </div>
  );
}

// Per number: does opening a chat in ChatWave send blue ticks (and mark it read on the phone)?
function ReadReceiptsSetting({ account }) {
  const { upsert } = useWhatsApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const on = account.sendReadReceipts !== false;

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      upsert((await api(accountPath(account.id), { method: "PATCH", body: { sendReadReceipts: !on } })).account);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card mt-4 px-5 py-4">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Send read receipts (blue ticks)</p>
          <p className="text-sm text-zinc-500">
            {on
              ? "Opening a chat in ChatWave shows blue ticks to the sender and marks it read on the phone."
              : "Opening a chat in ChatWave only clears it here. No blue ticks are sent."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Send read receipts"
          onClick={toggle}
          disabled={busy}
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? "bg-brand-600" : "bg-zinc-300"} disabled:opacity-60`}
        >
          <span className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-snow shadow transition ${on ? "translate-x-5" : ""}`} />
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
