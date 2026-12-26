"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import Sheet from "@/components/Sheet";
import { QUEUE_LABEL, STATUS_CHIP, contentPreview, recipientName, toIstInput } from "./format";
import { Segmented } from "./ScheduleSheet";

const fmt = (v) =>
  v ? new Date(v).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kolkata" }) : "—";

// Everything about one queue item: what, to whom, by whom, times, attempts, history
export function ItemDetails({ item, onClose }) {
  const media = item.content?.media;
  return (
    <Sheet title="Message details" onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`badge ${STATUS_CHIP[item.status]}`}>{item.status}</span>
          {item.wasMissed && <span className="badge bg-amber-50 text-amber-700">was missed</span>}
          <span className="badge bg-zinc-100 text-zinc-600">{item.source === "api" ? "API" : "Dashboard"}</span>
          <span className="badge bg-zinc-100 text-zinc-600">{QUEUE_LABEL[item.queue]}</span>
        </div>

        <dl className="grid gap-3 sm:grid-cols-2">
          <Field label="To">
            {recipientName(item)} {item.to?.isGroup && "(group)"}
            {item.to?.phone && item.to?.name && <span className="block text-xs text-zinc-500">+{item.to.phone}</span>}
          </Field>
          <Field label="Queued by">{item.createdByName || "—"}</Field>
          <Field label="Send time">{item.sendAt ? fmt(item.sendAt) : "As soon as possible"}</Field>
          <Field label="Queued at">{fmt(item.createdAt)}</Field>
          <Field label="Sent">{fmt(item.sentAt)}</Field>
          <Field label="Delivered">{fmt(item.deliveredAt)}</Field>
          <Field label="Read">{fmt(item.readAt)}</Field>
          <Field label="Attempts">{item.attempts}</Field>
        </dl>

        {item.lastError && <p className="rounded-xl bg-red-50 px-3 py-2 text-red-600">{item.lastError}</p>}

        <div>
          <p className="label">Message</p>
          <div className="mt-1.5 rounded-xl bg-zinc-50 px-3 py-2.5 whitespace-pre-wrap">{item.content?.text || contentPreview(item)}</div>
          {media?.url && (
            <a href={media.url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold text-brand-700">
              Open {media.fileName || "attached file"}
            </a>
          )}
        </div>

        {item.apiRequest && (
          <div>
            <p className="label">API request</p>
            <pre className="mt-1.5 max-h-48 overflow-auto rounded-xl bg-zinc-50 px-3 py-2.5 text-xs">{JSON.stringify(item.apiRequest, null, 2)}</pre>
          </div>
        )}

        <div>
          <p className="label">History</p>
          <ol className="mt-1.5 space-y-1.5">
            {item.history?.map((h, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-44 shrink-0 text-xs text-zinc-500">{fmt(h.at)}</span>
                <span>
                  <span className="font-semibold">{h.status}</span>
                  {h.note && <span className="text-zinc-500"> · {h.note}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Sheet>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

// Change text / time / queue of a waiting item
export function EditItemSheet({ accountId, item, onClose }) {
  const [text, setText] = useState(item.content?.text ?? "");
  const [when, setWhen] = useState(item.sendAt ? "later" : "now");
  const [sendAt, setSendAt] = useState(item.sendAt ? toIstInput(new Date(item.sendAt)) : "");
  const [queue, setQueue] = useState(item.queue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/queue/${accountId}/items/${item.id}`, {
        method: "PATCH",
        body: { text, sendAt: when === "later" ? sendAt : "", queue },
      });
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={`Edit message to ${recipientName(item)}`}
      onClose={onClose}
      busy={busy}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="edit-item-form" disabled={busy} className="btn-primary">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      }
    >
      <form id="edit-item-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="label" htmlFor="edit-item-text">
            {item.content?.media?.url ? "Caption" : "Message"}
          </label>
          <textarea id="edit-item-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} className="input mt-1.5 resize-y" />
        </div>
        <div>
          <p className="label">When</p>
          <Segmented
            value={when}
            onChange={setWhen}
            options={[
              ["now", "As soon as possible"],
              ["later", "Pick a time"],
            ]}
          />
          {when === "later" && <input type="datetime-local" required value={sendAt} onChange={(e) => setSendAt(e.target.value)} className="input mt-2" />}
        </div>
        <div>
          <label className="label" htmlFor="edit-item-queue">
            Queue
          </label>
          <select id="edit-item-queue" value={queue} onChange={(e) => setQueue(e.target.value)} className="input mt-1.5">
            {["priority", "next", "hold"].map((q) => (
              <option key={q} value={q}>
                {QUEUE_LABEL[q]}
              </option>
            ))}
          </select>
        </div>
        {item.status === "missed" && when === "later" && <p className="text-xs text-zinc-500">A new time puts it back in the queue.</p>}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
      </form>
    </Sheet>
  );
}

