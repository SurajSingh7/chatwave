"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import PageHeader, { Page } from "@/components/PageHeader";
import RequirePermission from "@/components/RequirePermission";
import { CloseIcon } from "@/components/Icons";

export default function SettingsPage() {
  return (
    <RequirePermission permission="settings.manage">
      <Settings />
    </RequirePermission>
  );
}

function Settings() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;
    api("/settings")
      .then((d) => !ignore && setData(d))
      .catch((err) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, []);

  return (
    <Page>
      <PageHeader title="Settings" subtitle="Alert emails and media limits for all numbers" />
      {error && <p className="mb-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
      {!data && !error && <div className="card h-48 animate-pulse" />}
      {data && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Alerts data={data} onSaved={setData} />
          <MediaLimits data={data} onSaved={setData} />
        </div>
      )}
    </Page>
  );
}

const ALERTS = [
  ["disconnected", "Number disconnected for 5+ minutes", "And an email when it's back"],
  ["loggedOut", "Number logged out (needs a new QR)", "And an email when it's linked again"],
  ["failed", "Messages failed after all retries", "Collected: at most one email per 15 min per number"],
  ["missed", "Messages missed their time", "Collected: at most one email per 15 min per number"],
];

function Alerts({ data, onSaved }) {
  const [recipients, setRecipients] = useState(data.alerts.recipients);
  const [input, setInput] = useState("");
  const [toggles, setToggles] = useState(Object.fromEntries(ALERTS.map(([k]) => [k, data.alerts[k]])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ ok: false, text: "" });

  function add() {
    const email = input.trim().toLowerCase();
    if (email && !recipients.includes(email)) setRecipients([...recipients, email]);
    setInput("");
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMessage({ ok: false, text: "" });
    try {
      onSaved(await api("/settings", { method: "PATCH", body: { alerts: { recipients, ...toggles } } }));
      setMessage({ ok: true, text: "Saved" });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setMessage({ ok: false, text: "" });
    try {
      await api("/settings/test-email", { method: "POST" });
      setMessage({ ok: true, text: "Test email sent. Check the inbox (and spam)." });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-5">
      <div>
        <p className="font-semibold">Alert emails</p>
        <p className="text-sm text-zinc-500">One email per problem and one when it&apos;s fixed. No repeats.</p>
      </div>

      {!data.mailConfigured && (
        <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-700">
          Email isn&apos;t set up yet: add SMTP_USER (a Gmail address) and SMTP_PASS (its App Password) to the backend .env and restart it.
        </p>
      )}

      <div>
        <p className="label">Send alerts to</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {recipients.length === 0 && <span className="text-sm text-zinc-500">{data.defaultRecipient} (Super Admin, default)</span>}
          {recipients.map((r) => (
            <span key={r} className="flex items-center gap-1 rounded-full bg-zinc-100 py-1 pr-1.5 pl-3 text-sm">
              {r}
              <button type="button" onClick={() => setRecipients(recipients.filter((x) => x !== r))} aria-label={`Remove ${r}`} className="text-zinc-400 hover:text-zinc-800">
                <CloseIcon size={14} />
              </button>
            </span>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <input
            type="email"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
            placeholder="name@example.com"
            className="input"
          />
          <button type="button" onClick={add} className="btn-ghost shrink-0 ring-1 ring-zinc-200">
            Add
          </button>
        </div>
      </div>

      <fieldset>
        <legend className="label">Email me when…</legend>
        <div className="mt-1 space-y-1">
          {ALERTS.map(([key, label, hint]) => (
            <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-zinc-50">
              <input type="checkbox" checked={toggles[key]} onChange={(e) => setToggles({ ...toggles, [key]: e.target.checked })} className="h-5 w-5 accent-brand-700" />
              <span className="text-sm">
                {label}
                <span className="block text-xs text-zinc-500">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {message.text && <p className={`mr-auto text-sm ${message.ok ? "text-brand-700" : "text-red-600"}`}>{message.text}</p>}
        <button type="button" onClick={test} disabled={!data.mailConfigured} className="btn-ghost ring-1 ring-zinc-200">
          Send test email
        </button>
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">If the whole server is down it can&apos;t email: the uptime monitor (set up when going live) covers that.</p>
    </form>
  );
}

const KINDS = [
  ["image", "Photo"],
  ["video", "Video (and audio)"],
  ["document", "Document"],
];

function MediaLimits({ data, onSaved }) {
  const [limits, setLimits] = useState(Object.fromEntries(KINDS.map(([k]) => [k, String(data.mediaLimitsMb[k])])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ ok: false, text: "" });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMessage({ ok: false, text: "" });
    try {
      const body = { mediaLimitsMb: Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, Number(v)])) };
      onSaved(await api("/settings", { method: "PATCH", body }));
      setMessage({ ok: true, text: "Saved" });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-5">
      <div>
        <p className="font-semibold">Media limits</p>
        <p className="text-sm text-zinc-500">Biggest file ChatWave sends (inbox replies, queue, API). Incoming media always uses the maximum.</p>
      </div>
      <div className="space-y-3">
        {KINDS.map(([key, label]) => (
          <div key={key} className="flex items-center gap-3">
            <label htmlFor={`limit-${key}`} className="w-40 text-sm font-semibold">
              {label}
            </label>
            <input
              id={`limit-${key}`}
              type="number"
              min={1}
              max={data.mediaMaxMb[key]}
              required
              value={limits[key]}
              onChange={(e) => setLimits({ ...limits, [key]: e.target.value })}
              className="input w-28"
            />
            <span className="text-sm text-zinc-500">MB (max {data.mediaMaxMb[key]})</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-end gap-3">
        {message.text && <p className={`mr-auto text-sm ${message.ok ? "text-brand-700" : "text-red-600"}`}>{message.text}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? "Saving…" : "Save limits"}
        </button>
      </div>
    </form>
  );
}
