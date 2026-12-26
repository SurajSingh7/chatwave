"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import PageHeader, { Page } from "@/components/PageHeader";
import RequirePermission from "@/components/RequirePermission";
import ConfirmDialog from "@/components/ConfirmDialog";
import Menu, { MenuItem } from "@/components/Menu";
import { KeyIcon, MoreIcon, PlusIcon } from "@/components/Icons";
import KeySheet, { SecretDialog } from "@/components/apikeys/KeySheet";
import ApiDocs from "@/components/apikeys/ApiDocs";
import GuideSheet from "@/components/apikeys/IntegrationGuide";

const fmt = (v) => (v ? new Date(v).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "Never");

export default function ApiKeysPage() {
  return (
    <RequirePermission permission="apikeys.manage">
      <ApiKeys />
    </RequirePermission>
  );
}

function ApiKeys() {
  const [tab, setTab] = useState("keys");
  const [keys, setKeys] = useState(null);
  const [options, setOptions] = useState(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(null); // null | {} (new) | key
  const [secret, setSecret] = useState(null); // { value, key } right after create / rotate
  const [guide, setGuide] = useState(null); // { key, secret? }
  const [confirm, setConfirm] = useState(null); // { key, kind: "revoke" | "rotate" }

  useEffect(() => {
    let ignore = false;
    Promise.all([api("/apikeys"), api("/apikeys/options")])
      .then(([k, o]) => {
        if (ignore) return;
        setKeys(k.keys);
        setOptions(o);
      })
      .catch((err) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, [reloadKey]);
  const reload = () => setReloadKey((k) => k + 1);

  const numberLabel = (id) => options?.numbers.find((n) => n.id === id)?.label ?? "Removed number";
  const defaultNumber = options?.numbers.find((n) => n.number)?.number;

  return (
    <Page>
      <PageHeader
        title="API keys"
        subtitle="Let other apps send WhatsApp messages through ChatWave"
        action={
          tab === "keys" && (
            <button onClick={() => setEditing({})} disabled={!options?.numbers.length} className="btn-primary">
              <PlusIcon size={18} strokeWidth={2.4} />
              <span className="hidden sm:inline">New key</span>
            </button>
          )
        }
      />

      <div className="mb-4 inline-flex rounded-xl bg-zinc-100 p-1">
        {[
          ["keys", "Keys"],
          ["activity", "Activity"],
          ["docs", "Docs"],
        ].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`min-h-9 rounded-lg px-4 text-sm font-semibold transition ${tab === key ? "bg-white text-brand-700 shadow-sm" : "text-zinc-500 hover:text-zinc-900"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="mb-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}

      {tab === "keys" && (
        <>
          {!keys && !error && <div className="card h-40 animate-pulse" />}
          {keys?.length === 0 && (
            <div className="card px-6 py-12 text-center">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-100 text-brand-700">
                <KeyIcon />
              </span>
              <p className="mt-4 font-semibold">No API keys yet</p>
              <p className="mt-1 text-sm text-zinc-500">Create a key for each app that should send messages.</p>
            </div>
          )}
          {keys?.length > 0 && (
            <ul className="card divide-y divide-zinc-100">
              {keys.map((k) => {
                const state = k.revokedAt ? "Revoked" : k.expiresAt && new Date(k.expiresAt) < new Date() ? "Expired" : "Active";
                return (
                  <li key={k.id} className="flex items-center gap-3 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{k.name}</span>
                        <code className="font-mono text-xs text-zinc-500">{k.prefix}</code>
                        <span className={`badge ${state === "Active" ? "bg-brand-100 text-brand-800" : "bg-red-50 text-red-600"}`}>{state}</span>
                      </p>
                      <p className="truncate text-sm text-zinc-500">
                        {k.accounts.map(numberLabel).join(", ")} · {k.usage.day} today · {k.usage.total} total · last used {fmt(k.lastUsedAt)}
                      </p>
                    </div>
                    {k.canManage && !k.revokedAt && (
                      <Menu label={`Actions for ${k.name}`} className="btn-ghost -mr-2 h-10 w-10 px-0" trigger={<MoreIcon size={20} />}>
                        {(close) => (
                          <>
                            <MenuItem onClick={() => (close(), setGuide({ key: k }))}>Share guide</MenuItem>
                            <MenuItem onClick={() => (close(), setEditing(k))}>Edit</MenuItem>
                            <MenuItem onClick={() => (close(), setConfirm({ key: k, kind: "rotate" }))}>Rotate (new secret)</MenuItem>
                            <MenuItem danger onClick={() => (close(), setConfirm({ key: k, kind: "revoke" }))}>
                              Revoke
                            </MenuItem>
                          </>
                        )}
                      </Menu>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {tab === "activity" && <Activity keys={keys ?? []} />}
      {tab === "docs" && <ApiDocs defaultNumber={defaultNumber} />}

      {editing && options && (
        <KeySheet
          apiKey={editing.id ? editing : null}
          options={options}
          onClose={() => setEditing(null)}
          onSaved={(_key, newSecret) => {
            setEditing(null);
            if (newSecret) setSecret({ value: newSecret, key: _key });
            reload();
          }}
        />
      )}
      {secret && (
        <SecretDialog
          secret={secret.value}
          onClose={() => setSecret(null)}
          onShareGuide={() => {
            setGuide({ key: secret.key, secret: secret.value });
            setSecret(null);
          }}
        />
      )}
      {guide && options && <GuideSheet apiKey={guide.key} options={options} secret={guide.secret} onClose={() => setGuide(null)} />}
      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "revoke" ? `Revoke "${confirm.key.name}"?` : `Rotate "${confirm.key.name}"?`}
          message={
            confirm.kind === "revoke"
              ? "The key stops working at once. Its messages stay in the queue history."
              : "A new secret is made and the current one stops working at once. Update the other app right after."
          }
          confirmLabel={confirm.kind === "revoke" ? "Revoke" : "Rotate"}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const data = await api(`/apikeys/${confirm.key.id}/${confirm.kind}`, { method: "POST" });
            setConfirm(null);
            if (data.secret) setSecret({ value: data.secret, key: data.key });
            reload();
          }}
        />
      )}
    </Page>
  );
}

// Every API request (90 days), newest first
function Activity({ keys }) {
  const [keyId, setKeyId] = useState("");
  const [logs, setLogs] = useState(null);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    let ignore = false;
    api(`/apikeys/logs?${new URLSearchParams(keyId ? { key: keyId } : {})}`)
      .then((d) => {
        if (ignore) return;
        setLogs(d.logs);
        setHasMore(d.hasMore);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [keyId]);

  async function more() {
    const d = await api(`/apikeys/logs?${new URLSearchParams({ ...(keyId ? { key: keyId } : {}), before: logs.at(-1).at })}`);
    setLogs([...logs, ...d.logs]);
    setHasMore(d.hasMore);
  }

  return (
    <div>
      <select value={keyId} onChange={(e) => setKeyId(e.target.value)} className="input mb-3 sm:max-w-xs">
        <option value="">All keys</option>
        {keys.map((k) => (
          <option key={k.id} value={k.id}>
            {k.name}
          </option>
        ))}
      </select>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-100 text-xs text-zinc-500 uppercase">
            <tr>
              {["Time", "Key", "Request", "Result", "IP"].map((h) => (
                <th key={h} className="px-4 py-2.5 font-semibold whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {logs?.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                  No API requests yet.
                </td>
              </tr>
            )}
            {logs?.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2 whitespace-nowrap text-zinc-600">{fmt(l.at)}</td>
                <td className="px-4 py-2 whitespace-nowrap">{l.keyName || <span className="text-zinc-400">unknown key</span>}</td>
                <td className="px-4 py-2 font-mono text-xs whitespace-nowrap">
                  {l.method} {l.path}
                </td>
                <td className="px-4 py-2 whitespace-nowrap">
                  <span className={`badge ${l.status < 300 ? "bg-brand-100 text-brand-800" : l.status < 500 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600"}`}>{l.status}</span>{" "}
                  <span className="text-xs text-zinc-500">{l.code}</span>
                </td>
                <td className="px-4 py-2 font-mono text-xs whitespace-nowrap text-zinc-500">{l.ip?.replace(/^::ffff:/, "")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasMore && (
        <button onClick={more} className="btn-ghost mt-2 w-full">
          Load older
        </button>
      )}
      <p className="mt-2 text-xs text-zinc-500">Requests are kept for 90 days. Sent messages stay in each number&apos;s queue (Sent tab) forever.</p>
    </div>
  );
}

