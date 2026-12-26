"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import Sheet from "@/components/Sheet";
import { formatNumber } from "@/components/whatsapp/NumberSetup";

const SCOPES = [
  ["individuals", "Send to phone numbers"],
  ["groups", "Send to groups"],
  ["media", "Send photos, videos, documents"],
  ["priority", "Use ⚡ Priority"],
];

const lines = (text) =>
  text
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

// Create or edit an API key. onSaved(key, secret?) — a new key comes with its secret (shown once).
export default function KeySheet({ apiKey, options, onClose, onSaved }) {
  const isNew = !apiKey;
  const [name, setName] = useState(apiKey?.name ?? "");
  const [accounts, setAccounts] = useState(apiKey?.accounts ?? (options.numbers[0] ? [options.numbers[0].id] : []));
  const [defaultAccount, setDefaultAccount] = useState(apiKey?.defaultAccount ?? options.numbers[0]?.id ?? null);
  const [scopes, setScopes] = useState(apiKey?.scopes ?? { individuals: true, groups: false, media: true, priority: false });
  const [groups, setGroups] = useState(apiKey?.groups ?? []);
  const [individualsMode, setIndividualsMode] = useState(apiKey?.individualsMode ?? "any");
  const [individuals, setIndividuals] = useState((apiKey?.individuals ?? []).join("\n"));
  const [perMinute, setPerMinute] = useState(String(apiKey?.rateLimit?.perMinute ?? 60));
  const [perDay, setPerDay] = useState(String(apiKey?.rateLimit?.perDay ?? 5000));
  const [ips, setIps] = useState((apiKey?.ipWhitelist ?? []).join("\n"));
  const [expires, setExpires] = useState(apiKey?.expiresAt ? apiKey.expiresAt.slice(0, 10) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggle = (list, setList, id) => setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const groupChoices = options.groups.filter((g) => accounts.includes(g.accountId));

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = {
      name,
      accounts,
      defaultAccount: accounts.includes(defaultAccount) ? defaultAccount : accounts[0],
      scopes,
      groups: scopes.groups ? groups.filter((g) => groupChoices.some((c) => c.id === g)) : [],
      individualsMode,
      individuals: individualsMode === "allowlist" ? lines(individuals) : [],
      rateLimit: { perMinute: Number(perMinute), perDay: Number(perDay) },
      ipWhitelist: lines(ips),
      expiresAt: expires ? `${expires}T23:59:59+05:30` : null,
    };
    try {
      const data = isNew ? await api("/apikeys", { method: "POST", body }) : await api(`/apikeys/${apiKey.id}`, { method: "PATCH", body });
      onSaved(data.key, data.secret);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={isNew ? "New API key" : `Edit "${apiKey.name}"`}
      onClose={onClose}
      busy={busy}
      wide
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="key-form" disabled={busy || !accounts.length} className="btn-primary">
            {busy ? "Saving…" : isNew ? "Create key" : "Save"}
          </button>
        </div>
      }
    >
      <form id="key-form" onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="label" htmlFor="key-name">
            Name
          </label>
          <input id="key-name" required maxLength={60} placeholder="e.g. CRM, Website" value={name} onChange={(e) => setName(e.target.value)} className="input mt-1.5" />
        </div>

        <Section title="WhatsApp numbers" hint="The key may send from these. The default is used when the request has no 'from'.">
          {options.numbers.length === 0 && <p className="text-sm text-zinc-500">No numbers you can use.</p>}
          {options.numbers.map((n) => (
            <div key={n.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-zinc-50">
              <input type="checkbox" checked={accounts.includes(n.id)} onChange={() => toggle(accounts, setAccounts, n.id)} className="h-5 w-5 accent-brand-700" />
              <span className="min-w-0 flex-1 text-sm">
                {n.label} <span className="text-xs text-zinc-500">{formatNumber(n.number)}</span>
              </span>
              {accounts.includes(n.id) && (
                <label className="flex items-center gap-1.5 text-xs text-zinc-600">
                  <input type="radio" name="default-number" checked={defaultAccount === n.id} onChange={() => setDefaultAccount(n.id)} className="accent-brand-700" />
                  Default
                </label>
              )}
            </div>
          ))}
        </Section>

        <Section title="What it may do">
          <div className="grid gap-1 sm:grid-cols-2">
            {SCOPES.map(([key, label]) => (
              <label key={key} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-zinc-50">
                <input type="checkbox" checked={Boolean(scopes[key])} onChange={(e) => setScopes({ ...scopes, [key]: e.target.checked })} className="h-5 w-5 accent-brand-700" />
                <span className="text-sm">{label}</span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-zinc-500">On hold can only be used from the dashboard.</p>
        </Section>

        {scopes.groups && (
          <Section title="Groups it may send to">
            {groupChoices.length === 0 && <p className="text-sm text-zinc-500">The chosen numbers have no groups yet.</p>}
            <div className="max-h-48 overflow-y-auto">
              {groupChoices.map((g) => (
                <label key={g.id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-zinc-50">
                  <input type="checkbox" checked={groups.includes(g.id)} onChange={() => toggle(groups, setGroups, g.id)} className="h-5 w-5 accent-brand-700" />
                  <span className="text-sm">{g.name}</span>
                </label>
              ))}
            </div>
          </Section>
        )}

        {scopes.individuals && (
          <Section title="Phone numbers it may send to">
            <div className="flex gap-4 text-sm">
              {[
                ["any", "Any number"],
                ["allowlist", "Only these numbers"],
              ].map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="individuals-mode" checked={individualsMode === value} onChange={() => setIndividualsMode(value)} className="accent-brand-700" />
                  {label}
                </label>
              ))}
            </div>
            {individualsMode === "allowlist" && (
              <textarea rows={3} value={individuals} onChange={(e) => setIndividuals(e.target.value)} placeholder={"919876543210\n919812345678"} className="input mt-2 resize-y font-mono" />
            )}
          </Section>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="key-minute">
              Requests per minute
            </label>
            <input id="key-minute" type="number" min={1} required value={perMinute} onChange={(e) => setPerMinute(e.target.value)} className="input mt-1.5" />
          </div>
          <div>
            <label className="label" htmlFor="key-day">
              Messages per day
            </label>
            <input id="key-day" type="number" min={1} required value={perDay} onChange={(e) => setPerDay(e.target.value)} className="input mt-1.5" />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="key-ips">
              Allowed IPs (optional)
            </label>
            <textarea id="key-ips" rows={2} value={ips} onChange={(e) => setIps(e.target.value)} placeholder="Empty = any IP" className="input mt-1.5 resize-y font-mono" />
          </div>
          <div>
            <label className="label" htmlFor="key-expires">
              Expires (optional)
            </label>
            <input id="key-expires" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className="input mt-1.5" />
            <p className="mt-1 text-xs text-zinc-500">Works until the end of that day (IST).</p>
          </div>
        </div>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
      </form>
    </Sheet>
  );
}

function Section({ title, hint, children }) {
  return (
    <fieldset>
      <legend className="label">{title}</legend>
      {hint && <p className="mb-1 text-xs text-zinc-500">{hint}</p>}
      <div className="mt-1">{children}</div>
    </fieldset>
  );
}

// The secret right after creating / rotating: shown this one time only
export function SecretDialog({ secret, onClose, onShareGuide }) {
  const [copied, setCopied] = useState(false);
  return (
    <Sheet
      title="Copy your API key"
      onClose={onClose}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {onShareGuide && (
            <button onClick={onShareGuide} className="btn-ghost ring-1 ring-zinc-200">
              Share guide (with this key)
            </button>
          )}
          <button onClick={onClose} className="btn-primary">
            I saved it
          </button>
        </div>
      }
    >
      <p className="text-sm text-zinc-600">This is the only time the full key is shown. Store it somewhere safe (e.g. the other app&apos;s settings).</p>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-zinc-50 p-3">
        <code className="min-w-0 flex-1 font-mono text-sm break-all select-all">{secret}</code>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(secret);
            setCopied(true);
          }}
          className="btn-ghost shrink-0 ring-1 ring-zinc-200"
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
    </Sheet>
  );
}
