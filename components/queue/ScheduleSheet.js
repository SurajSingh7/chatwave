"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { uploadDirect } from "@/lib/backend";
import { useSession } from "@/lib/session";
import Sheet from "@/components/Sheet";
import { chatName } from "@/components/inbox/format";
import { formatSize } from "@/components/inbox/format";
import { QUEUE_LABEL, toIstInput } from "./format";

// Schedule a message into the queue: recipient (number or existing chat), text / file, time, queue
export default function ScheduleSheet({ accountId, onClose }) {
  const { can } = useSession();
  const canPickChat = can("inbox.view");
  const [mode, setMode] = useState("phone"); // phone | chat
  const [phone, setPhone] = useState("");
  const [chat, setChat] = useState(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [when, setWhen] = useState("now"); // now | later
  const [sendAt, setSendAt] = useState("");
  const [queue, setQueue] = useState("next");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    if (mode === "chat" && !chat) return setError("Pick a chat");
    if (when === "later" && !sendAt) return setError("Pick the date and time");
    setBusy(true);
    setError("");
    const form = new FormData();
    if (mode === "chat") form.append("chatId", chat.id);
    else form.append("phone", phone);
    form.append("text", text);
    if (file) form.append("file", file);
    if (when === "later") form.append("sendAt", sendAt); // IST, the backend reads it as +05:30
    form.append("queue", queue);
    try {
      if (file) {
        setProgress(0);
        await uploadDirect(`/queue/${accountId}/items`, form, setProgress);
      } else {
        await api(`/queue/${accountId}/items`, { method: "POST", body: form });
      }
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <Sheet
      title="Schedule a message"
      onClose={onClose}
      busy={busy}
      wide
      footer={
        <div className="flex items-center justify-end gap-2">
          {progress !== null && <span className="mr-auto text-sm text-zinc-500">Uploading {progress}%</span>}
          <button type="button" onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="schedule-form" disabled={busy} className="btn-primary">
            {busy ? "Saving…" : "Add to queue"}
          </button>
        </div>
      }
    >
      <form id="schedule-form" onSubmit={handleSubmit} className="space-y-5">
        <div>
          <p className="label">To</p>
          {canPickChat && (
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                ["phone", "Phone number"],
                ["chat", "Existing chat / group"],
              ]}
            />
          )}
          {mode === "phone" ? (
            <>
              <input
                type="tel"
                inputMode="numeric"
                required
                placeholder="919876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="input mt-2"
              />
              <p className="mt-1 text-xs text-zinc-500">Country code first (India: 91). It&apos;s checked on WhatsApp when it&apos;s sent.</p>
            </>
          ) : (
            <ChatPicker accountId={accountId} value={chat} onChange={setChat} />
          )}
        </div>

        <div>
          <label className="label" htmlFor="schedule-text">
            Message
          </label>
          <textarea
            id="schedule-text"
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={file ? "Caption (optional)" : "Type the message"}
            className="input mt-1.5 resize-y"
          />
          <div className="mt-2 flex items-center gap-3">
            <label className="btn-ghost cursor-pointer ring-1 ring-zinc-200">
              📎 {file ? "Change file" : "Attach a file"}
              <input type="file" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {file && (
              <span className="min-w-0 truncate text-sm text-zinc-600">
                {file.name} · {formatSize(file.size)}
                <button type="button" onClick={() => setFile(null)} className="ml-2 text-red-600">
                  Remove
                </button>
              </span>
            )}
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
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
            {when === "later" && (
              <>
                <input type="datetime-local" required min={toIstInput(new Date())} value={sendAt} onChange={(e) => setSendAt(e.target.value)} className="input mt-2" />
                <p className="mt-1 text-xs text-zinc-500">India time (IST)</p>
              </>
            )}
          </div>
          <div>
            <label className="label" htmlFor="schedule-queue">
              Queue
            </label>
            <select id="schedule-queue" value={queue} onChange={(e) => setQueue(e.target.value)} className="input mt-1.5">
              {["priority", "next", "hold"].map((q) => (
                <option key={q} value={q}>
                  {QUEUE_LABEL[q]}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-zinc-500">On hold is never sent until you move it.</p>
          </div>
        </div>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
      </form>
    </Sheet>
  );
}

export function Segmented({ value, onChange, options }) {
  return (
    <div className="mt-1.5 inline-flex flex-wrap rounded-xl bg-zinc-100 p-1">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={`min-h-9 rounded-lg px-3.5 text-sm font-medium transition ${value === key ? "bg-white text-brand-700 shadow-sm" : "text-zinc-500 hover:text-zinc-900"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// Search the chats of this number (people and groups)
function ChatPicker({ accountId, value, onChange }) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);

  useEffect(() => {
    let ignore = false;
    const t = setTimeout(() => {
      api(`/inbox/${accountId}/chats?${new URLSearchParams({ search: search.trim() })}`)
        .then((d) => !ignore && setResults(d.chats.slice(0, 8)))
        .catch(() => {});
    }, 250);
    return () => {
      ignore = true;
      clearTimeout(t);
    };
  }, [accountId, search]);

  if (value) {
    return (
      <div className="mt-2 flex items-center justify-between rounded-xl bg-brand-50 px-3 py-2.5">
        <span className="font-semibold">
          {chatName(value)} {value.type === "group" && <span className="text-xs font-normal text-zinc-500">(group)</span>}
        </span>
        <button type="button" onClick={() => onChange(null)} className="text-sm font-semibold text-brand-700">
          Change
        </button>
      </div>
    );
  }
  return (
    <div className="mt-2">
      <input type="search" placeholder="Search chats and groups" value={search} onChange={(e) => setSearch(e.target.value)} className="input" />
      <div className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-zinc-100">
        {results.length === 0 && <p className="px-3 py-3 text-sm text-zinc-500">No chats found</p>}
        {results.map((c) => (
          <button key={c.id} type="button" onClick={() => onChange(c)} className="block w-full px-3 py-2.5 text-left text-sm hover:bg-zinc-50">
            <span className="font-semibold">{chatName(c)}</span>
            <span className="ml-2 text-xs text-zinc-500">{c.type === "group" ? "Group" : c.phone ? `+${c.phone}` : ""}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
