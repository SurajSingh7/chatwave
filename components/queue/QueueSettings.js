"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useWhatsApp } from "@/lib/whatsapp";
import { accountPath } from "@/components/whatsapp/NumberSetup";

const MISSED_MODES = [
  ["first", "Send first", "Before the rest of the queue"],
  ["after", "Send after the queue", "Once nothing else is waiting"],
  ["ask", "Don't send, ask me", "Stays in the Missed tab"],
];

// Per number: gap between sends, retry waits, when a message counts as missed and what happens then
export default function QueueSettings({ account }) {
  const { upsert } = useWhatsApp();
  const q = account.queue ?? {};
  const [gap, setGap] = useState(String(q.gapSeconds ?? 5));
  const [retries, setRetries] = useState((q.retryMinutes ?? [1, 5, 15]).join(", "));
  const [missedAfter, setMissedAfter] = useState(String(q.missedAfterMinutes ?? 30));
  const [missedMode, setMissedMode] = useState(q.missedMode ?? "first");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ ok: false, text: "" });

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage({ ok: false, text: "" });
    try {
      const retryMinutes = retries
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      const body = { queue: { gapSeconds: Number(gap), retryMinutes, missedAfterMinutes: Number(missedAfter), missedMode } };
      upsert((await api(accountPath(account.id), { method: "PATCH", body })).account);
      setMessage({ ok: true, text: "Saved" });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  const risky = Number(gap) > 0 && Number(gap) < 3;

  return (
    <form onSubmit={handleSubmit} className="card mt-4 space-y-4 p-5">
      <div>
        <p className="font-semibold">Send queue</p>
        <p className="text-sm text-zinc-500">How the queue of this number sends. Inbox replies are not affected.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="q-gap">
            Gap between messages
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <input id="q-gap" type="number" min={1} max={3600} step={1} required value={gap} onChange={(e) => setGap(e.target.value)} className="input" />
            <span className="text-sm text-zinc-500">sec</span>
          </div>
          {risky && <p className="mt-1 text-xs text-amber-700">Under 3 seconds looks like spam to WhatsApp: the number may get banned.</p>}
        </div>
        <div>
          <label className="label" htmlFor="q-retries">
            Retry after (minutes)
          </label>
          <input id="q-retries" value={retries} onChange={(e) => setRetries(e.target.value)} placeholder="1, 5, 15" className="input mt-1.5" />
          <p className="mt-1 text-xs text-zinc-500">One retry per number, e.g. &quot;1, 5, 15&quot;. Empty = no retries.</p>
        </div>
        <div>
          <label className="label" htmlFor="q-missed">
            Missed when late by
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <input id="q-missed" type="number" min={1} max={10080} step={1} required value={missedAfter} onChange={(e) => setMissedAfter(e.target.value)} className="input" />
            <span className="text-sm text-zinc-500">min</span>
          </div>
        </div>
      </div>

      <fieldset>
        <legend className="label">A missed message is…</legend>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
          {MISSED_MODES.map(([value, label, hint]) => (
            <label
              key={value}
              className={`flex cursor-pointer gap-3 rounded-xl px-3 py-2.5 ring-1 transition ${missedMode === value ? "bg-brand-50 ring-brand-300" : "ring-zinc-200 hover:bg-zinc-50"}`}
            >
              <input type="radio" name="missed-mode" value={value} checked={missedMode === value} onChange={() => setMissedMode(value)} className="mt-1 accent-brand-700" />
              <span className="text-sm">
                <span className="font-semibold">{label}</span>
                <span className="block text-xs text-zinc-500">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex items-center justify-end gap-3">
        {message.text && <p className={`mr-auto text-sm ${message.ok ? "text-brand-700" : "text-red-600"}`}>{message.text}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? "Saving…" : "Save queue settings"}
        </button>
      </div>
    </form>
  );
}
