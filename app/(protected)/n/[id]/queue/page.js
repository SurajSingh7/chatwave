"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { useSocketEvent } from "@/lib/useSocketEvent";
import { useWorkspaceAccount } from "@/lib/workspace";
import { useWhatsApp } from "@/lib/whatsapp";
import { accountPath } from "@/components/whatsapp/NumberSetup";
import PageHeader, { Page } from "@/components/PageHeader";
import RequirePermission from "@/components/RequirePermission";
import Menu, { MenuItem } from "@/components/Menu";
import { MoreIcon, PlusIcon } from "@/components/Icons";
import ScheduleSheet from "@/components/queue/ScheduleSheet";
import { EditItemSheet, ItemDetails } from "@/components/queue/ItemSheet";
import { QUEUE_LABEL, STATUS_CHIP, TABS, contentPreview, formatWhen, recipientName } from "@/components/queue/format";

export default function QueuePage() {
  return (
    <RequirePermission permission="queue.manage">
      <Queue />
    </RequirePermission>
  );
}

const DRAGGABLE = ["priority", "next", "hold"];

function Queue() {
  const { id: accountId } = useParams();
  const account = useWorkspaceAccount();
  const { upsert } = useWhatsApp();
  const [tab, setTab] = useState("next");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [scheduling, setScheduling] = useState(false);
  const [details, setDetails] = useState(null);
  const [editing, setEditing] = useState(null);
  const [actionError, setActionError] = useState("");
  const dragId = useRef(null);

  useEffect(() => {
    let ignore = false;
    api(`/queue/${accountId}/items?tab=${tab}`)
      .then((d) => {
        if (ignore) return;
        setData(d);
        setError("");
      })
      .catch((err) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, [accountId, tab, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // Live: anything changed in this number's queue → reload (a little debounced); ETAs refresh every 30 s
  const pending = useRef(null);
  useSocketEvent("queue:changed", (e) => {
    if (e.accountId !== accountId) return;
    clearTimeout(pending.current);
    pending.current = setTimeout(reload, 300);
  });
  useEffect(() => {
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
  }, [reload]);

  async function act(path, body) {
    setActionError("");
    try {
      await api(`/queue/${accountId}${path}`, { method: "POST", body });
      reload();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function togglePause() {
    setActionError("");
    try {
      upsert((await api(accountPath(accountId), { method: "PATCH", body: { queue: { paused: !paused } } })).account);
      reload();
    } catch (err) {
      setActionError(err.message);
    }
  }

  // Drag & drop inside a queue tab
  function onDrop(targetId) {
    const from = dragId.current;
    dragId.current = null;
    if (!from || from === targetId || !data) return;
    const ids = data.items.map((i) => i.id);
    ids.splice(ids.indexOf(from), 1);
    ids.splice(ids.indexOf(targetId), 0, from);
    setData({ ...data, items: ids.map((id) => data.items.find((i) => i.id === id)) });
    act("/reorder", { queue: tab, ids });
  }

  const settings = data?.settings ?? account.queue;
  const paused = settings?.paused;
  const status = paused
    ? "Paused: nothing is sent until you resume."
    : account.status !== "connected"
      ? "Waiting for WhatsApp to connect."
      : `Sending one message every ${settings?.gapSeconds ?? "?"} s.`;

  return (
    <Page>
      <PageHeader
        title="Queue"
        subtitle={status}
        action={
          <div className="flex gap-2">
            <button onClick={togglePause} className={`btn-ghost ring-1 ${paused ? "text-brand-700 ring-brand-200" : "ring-zinc-200"}`}>
              {paused ? "▶ Resume" : "⏸ Pause"}
            </button>
            <button onClick={() => setScheduling(true)} className="btn-primary">
              <PlusIcon size={18} strokeWidth={2.4} />
              <span className="hidden sm:inline">Schedule</span>
            </button>
          </div>
        }
      />

      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4" role="tablist">
        {TABS.map((t) => {
          const count = data?.counts?.[t.key];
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
              {count > 0 && <span className={`rounded-full px-1.5 text-xs ${active ? "bg-white/20" : "bg-zinc-100 text-zinc-500"}`}>{count}</span>}
            </button>
          );
        })}
      </div>

      {(error || actionError) && <p className="mb-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error || actionError}</p>}
      {!data && !error && <div className="card h-40 animate-pulse" />}
      {data?.tab === tab && data.items.length === 0 && <div className="card px-6 py-10 text-center text-sm text-zinc-500">{EMPTY[tab]}</div>}

      {data?.tab === tab && data.items.length > 0 && (
        <ul className="card divide-y divide-zinc-100">
          {data.items.map((item, index) => (
            <Row
              key={item.id}
              item={item}
              index={index}
              tab={tab}
              last={index === data.items.length - 1}
              draggable={DRAGGABLE.includes(tab)}
              onDragStart={() => (dragId.current = item.id)}
              onDrop={() => onDrop(item.id)}
              onOpen={() => setDetails(item)}
              onEdit={() => setEditing(item)}
              act={(path, body) => act(`/items/${item.id}${path}`, body)}
              patchQueue={async (queue) => {
                setActionError("");
                try {
                  await api(`/queue/${accountId}/items/${item.id}`, { method: "PATCH", body: { queue } });
                  reload();
                } catch (err) {
                  setActionError(err.message);
                }
              }}
            />
          ))}
        </ul>
      )}

      {scheduling && <ScheduleSheet accountId={accountId} onClose={() => (setScheduling(false), reload())} />}
      {details && <ItemDetails item={details} onClose={() => setDetails(null)} />}
      {editing && <EditItemSheet accountId={accountId} item={editing} onClose={() => (setEditing(null), reload())} />}
    </Page>
  );
}

const EMPTY = {
  priority: "Nothing in Priority.",
  next: "Nothing waiting. Schedule a message to start.",
  hold: "Nothing on hold.",
  missed: "No missed messages.",
  sent: "Nothing sent yet.",
  failed: "No failed messages.",
};

function Row({ item, index, tab, last, draggable, onDragStart, onDrop, onOpen, onEdit, act, patchQueue }) {
  const waiting = ["queued", "missed"].includes(item.status);
  const time =
    item.status === "sending"
      ? "Sending…"
      : item.nextAttemptAt && item.status === "queued"
        ? `Retry ${formatWhen(item.nextAttemptAt)}`
        : item.eta
          ? `ETA ${formatWhen(item.eta)}`
          : item.sendAt && waiting
            ? `At ${formatWhen(item.sendAt)}`
            : item.sentAt
              ? formatWhen(item.sentAt)
              : tab === "hold"
                ? "On hold"
                : "";

  return (
    <li
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={(e) => draggable && e.preventDefault()}
      onDrop={onDrop}
      className="flex items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4"
    >
      {draggable && (
        <span className="hidden cursor-grab text-zinc-300 select-none sm:block" title="Drag to reorder">
          ⠿
        </span>
      )}
      {draggable && <span className="w-6 shrink-0 text-center text-xs font-semibold text-zinc-400">{index + 1}</span>}

      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <p className="flex items-center gap-2">
          <span className="truncate font-semibold">{recipientName(item)}</span>
          {item.to?.isGroup && <span className="badge bg-zinc-100 text-zinc-500">group</span>}
          {item.source === "api" && <span className="badge bg-sky-50 text-sky-700">API</span>}
          {item.wasMissed && tab !== "missed" && <span className="badge bg-amber-50 text-amber-700">was missed</span>}
        </p>
        <p className="truncate text-sm text-zinc-500">{contentPreview(item)}</p>
        {item.lastError && (tab === "failed" || item.nextAttemptAt) && <p className="truncate text-xs text-red-600">{item.lastError}</p>}
      </button>

      <div className="hidden shrink-0 text-right sm:block">
        <p className="text-sm font-medium text-zinc-700">{time}</p>
        {["sent", "failed"].includes(tab) && <span className={`badge ${STATUS_CHIP[item.status]}`}>{item.status}</span>}
      </div>

      {draggable && (
        <div className="flex shrink-0 flex-col">
          <button type="button" disabled={index === 0} onClick={() => act("/move", { direction: "up" })} aria-label="Move up" className="px-1 text-zinc-400 hover:text-zinc-900 disabled:opacity-20">
            ▲
          </button>
          <button type="button" disabled={last} onClick={() => act("/move", { direction: "down" })} aria-label="Move down" className="px-1 text-zinc-400 hover:text-zinc-900 disabled:opacity-20">
            ▼
          </button>
        </div>
      )}

      <Menu label="Actions" className="btn-ghost -mr-2 h-10 w-10 shrink-0 px-0" trigger={<MoreIcon size={20} />}>
        {(close) => {
          const run = (fn) => () => {
            close();
            fn();
          };
          return (
            <>
              <p className="px-4 pt-1 pb-2 text-xs text-zinc-500 sm:hidden">{time}</p>
              <MenuItem onClick={run(onOpen)}>Details</MenuItem>
              {(waiting || item.status === "failed") && <MenuItem onClick={run(() => act("/send-now"))}>{item.status === "failed" ? "Retry now" : "Send now"}</MenuItem>}
              {waiting && <MenuItem onClick={run(onEdit)}>Edit</MenuItem>}
              {item.status === "queued" &&
                ["priority", "next", "hold"]
                  .filter((q) => q !== item.queue)
                  .map((q) => (
                    <MenuItem key={q} onClick={run(() => patchQueue(q))}>
                      Move to {QUEUE_LABEL[q]}
                    </MenuItem>
                  ))}
              {(waiting || item.status === "failed") && (
                <MenuItem danger onClick={run(() => act("/cancel"))}>
                  Cancel
                </MenuItem>
              )}
            </>
          );
        }}
      </Menu>
    </li>
  );
}
