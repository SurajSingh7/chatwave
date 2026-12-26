"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useWhatsApp } from "@/lib/whatsapp";
import Sheet from "@/components/Sheet";
import ConfirmDialog from "@/components/ConfirmDialog";

// Shared pieces for managing a WhatsApp number (Home list + the number's "Number" tab)

export const accountPath = (id) => `/whatsapp/accounts/${id}`;

// "919569370485" → "+91 95693 70485" (Indian numbers); others: "+<digits>"
export function formatNumber(number) {
  if (!number) return "—";
  if (/^91\d{10}$/.test(number)) return `+91 ${number.slice(2, 7)} ${number.slice(7)}`;
  return `+${number}`;
}

// Add a number (just a label; linking happens on its Number tab) or rename one.
// onDone receives the saved account.
export function LabelSheet({ account, onClose, onDone }) {
  const { reload, upsert } = useWhatsApp();
  const [label, setLabel] = useState(account?.label ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { account: saved } = account
        ? await api(accountPath(account.id), { method: "PATCH", body: { label } })
        : await api("/whatsapp/accounts", { method: "POST", body: { label } });
      if (account) upsert(saved);
      await reload();
      onDone?.(saved);
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={account ? "Rename number" : "Add number"}
      onClose={onClose}
      busy={busy}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="label-form" disabled={busy} className="btn-primary">
            {busy ? "Saving…" : account ? "Save" : "Add"}
          </button>
        </div>
      }
    >
      <form id="label-form" onSubmit={handleSubmit}>
        <label className="label" htmlFor="wa-label">
          Label
        </label>
        <input
          id="wa-label"
          required
          autoFocus
          maxLength={40}
          placeholder="Sales, Support…"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="input mt-1.5"
        />
        <p className="mt-1 text-xs text-zinc-500">A name for this number inside ChatWave. Users get access per number.</p>
        {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
      </form>
    </Sheet>
  );
}

// "Log out" / "Remove" confirmation. onRemoved runs after a removal (e.g. leave the workspace).
export function NumberConfirm({ account, kind, onClose, onRemoved }) {
  const { upsert, reload } = useWhatsApp();

  if (kind === "logout") {
    return (
      <ConfirmDialog
        title={`Log out "${account.label}"?`}
        message="ChatWave is removed from the phone's linked devices. Nothing is sent or received on this number until you link it again."
        confirmLabel="Log out"
        onCancel={onClose}
        onConfirm={async () => {
          upsert((await api(`${accountPath(account.id)}/logout`, { method: "POST" })).account);
          onClose();
        }}
      />
    );
  }
  return (
    <ConfirmDialog
      title={`Remove "${account.label}"?`}
      message="The number is logged out and removed from ChatWave. Users lose their access to it."
      confirmLabel="Remove"
      onCancel={onClose}
      onConfirm={async () => {
        await api(accountPath(account.id), { method: "DELETE" });
        await reload();
        onClose();
        onRemoved?.();
      }}
    />
  );
}

// Everything needed to link a number: QR / pairing code panels, reconnect, or the connect form
export function LinkPanel({ account }) {
  const { upsert } = useWhatsApp();
  const [error, setError] = useState("");
  const base = accountPath(account.id);

  async function run(path, body) {
    setError("");
    try {
      upsert((await api(path, { method: "POST", body })).account);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}

      {account.qr && <QrPanel qr={account.qr} onCancel={() => run(`${base}/logout`)} />}
      {account.pairingCode && <PairingPanel code={account.pairingCode} onCancel={() => run(`${base}/logout`)} />}

      {account.status === "disconnected" && (
        <div className="mt-4 border-t border-zinc-100 pt-4">
          <p className="text-sm text-zinc-600">The saved session is kept. Make sure no other ChatWave server uses it, then reconnect.</p>
          <button onClick={() => run(`${base}/connect`)} className="btn-primary mt-3">
            Reconnect
          </button>
        </div>
      )}

      {["qr_needed", "logged_out"].includes(account.status) && !account.qr && !account.pairingCode && (
        <ConnectForm id={account.id} onConnect={(phone) => run(`${base}/connect`, phone ? { phone } : undefined)} />
      )}
    </>
  );
}

function ConnectForm({ id, onConnect }) {
  const [mode, setMode] = useState("qr");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    await onConnect(mode === "phone" ? phone : null);
    setBusy(false);
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 border-t border-zinc-100 pt-4">
      <p className="font-semibold">Link this number</p>
      <div className="mt-3 inline-flex rounded-xl bg-zinc-100 p-1">
        {[
          ["qr", "Scan QR code"],
          ["phone", "Use phone number"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            className={`min-h-9 rounded-lg px-3.5 text-sm font-medium transition ${
              mode === value ? "bg-white text-brand-700 shadow-sm" : "text-zinc-500 hover:text-zinc-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "qr" ? (
        <p className="mt-3 text-sm text-zinc-500">A QR code appears here. Scan it with the WhatsApp app on the phone.</p>
      ) : (
        <div className="mt-3">
          <label className="label" htmlFor={`wa-phone-${id}`}>
            WhatsApp number
          </label>
          <input
            id={`wa-phone-${id}`}
            type="tel"
            inputMode="numeric"
            required
            placeholder="919876543210"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="input mt-1.5 sm:max-w-xs"
          />
          <p className="mt-1 text-xs text-zinc-500">
            Country code first (India: 91), then the number. No + or spaces. Handy when this page is open on the same phone.
          </p>
        </div>
      )}

      <button type="submit" disabled={busy} className="btn-primary mt-4">
        {busy ? "Starting…" : mode === "qr" ? "Show QR code" : "Get pairing code"}
      </button>
    </form>
  );
}

function Steps({ children }) {
  return <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-zinc-600">{children}</ol>;
}

function QrPanel({ qr, onCancel }) {
  return (
    <div className="mt-4 flex flex-col items-center gap-5 border-t border-zinc-100 pt-4 sm:flex-row sm:items-start">
      {/* White box on purpose: QR scanners need dark-on-light, also in dark mode */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="WhatsApp QR code" width={240} height={240} className="rounded-xl bg-snow p-2 ring-1 ring-zinc-200" />
      <div className="min-w-0">
        <p className="font-semibold">Scan with WhatsApp</p>
        <Steps>
          <li>Open WhatsApp on the phone</li>
          <li>Android: ⋮ menu → Linked devices. iPhone: Settings → Linked Devices</li>
          <li>Tap &quot;Link a device&quot; and point the camera at this code</li>
        </Steps>
        <p className="mt-3 text-xs text-zinc-500">The code refreshes by itself every ~20 seconds.</p>
        <button onClick={onCancel} className="btn-ghost mt-3 -ml-3">
          Cancel
        </button>
      </div>
    </div>
  );
}

function PairingPanel({ code, onCancel }) {
  const pretty = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
  return (
    <div className="mt-4 border-t border-zinc-100 pt-4">
      <p className="font-semibold">Enter this code in WhatsApp</p>
      <p className="mt-3 font-mono text-4xl font-bold tracking-[0.2em] text-brand-700 select-all">{pretty}</p>
      <Steps>
        <li>Open WhatsApp on the phone of this number (no notification needed)</li>
        <li>Android: ⋮ menu → Linked devices. iPhone: Settings → Linked Devices</li>
        <li>Tap &quot;Link a device&quot;, then &quot;Link with phone number instead&quot; at the bottom of the scanner</li>
        <li>Type the code. It expires after a few minutes.</li>
      </Steps>
      <button onClick={onCancel} className="btn-ghost mt-3 -ml-3">
        Cancel
      </button>
    </div>
  );
}
