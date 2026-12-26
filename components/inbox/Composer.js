"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { uploadDirect } from "@/lib/backend";
import { CloseIcon } from "@/components/Icons";
import { formatSize } from "./format";

const PaperclipIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m21.4 11.6-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
  </svg>
);
const SendIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
  </svg>
);

// Reply box under a conversation: text, one attachment, reply-to quote, or editing an own message.
// The parent gives it a new key per edited message, so the text starts from that message.
export default function Composer({ base, accountId, replyTo, onCancelReply, editing, onCancelEdit, onSent }) {
  const [text, setText] = useState(editing?.text ?? "");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null); // object URL of an attached image
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null); // upload % of the attached file
  const [error, setError] = useState("");
  const input = useRef(null);
  const fileInput = useRef(null);

  useEffect(() => {
    if (replyTo || editing) input.current?.focus();
  }, [replyTo, editing]);

  // Free the image preview when it changes or the box goes away
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  function attach(next) {
    setFile(next);
    setPreview(next?.type.startsWith("image/") ? URL.createObjectURL(next) : null);
  }

  // Grow with the text, up to ~6 lines
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [text]);

  function reset() {
    setText("");
    attach(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function submit() {
    if (busy || (!text.trim() && !file)) return;
    setBusy(true);
    setError("");
    try {
      if (editing) {
        await api(`/inbox/${accountId}/messages/${editing.id}`, { method: "PATCH", body: { text } });
        onCancelEdit();
      } else {
        const form = new FormData();
        form.append("text", text);
        if (file) form.append("file", file);
        if (replyTo) form.append("quotedId", replyTo.id);
        // Files go straight to the backend with a progress bar; text through the normal API
        if (file) {
          setProgress(0);
          await uploadDirect(`${base}/messages`, form, setProgress);
        } else {
          await api(`${base}/messages`, { method: "POST", body: form });
        }
        onCancelReply();
        onSent();
      }
      reset();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setProgress(null);
      input.current?.focus();
    }
  }

  function onKeyDown(e) {
    // Enter sends, Shift+Enter makes a new line (phones: the keyboard's Enter stays a new line)
    const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && !touch) {
      e.preventDefault();
      submit();
    }
    if (e.key === "Escape" && editing) {
      onCancelEdit();
      reset();
    }
  }

  function cancelBar() {
    if (editing) {
      onCancelEdit();
      reset();
    } else {
      onCancelReply();
    }
  }

  // Bar above the box: what is being edited or replied to
  const barTitle = editing ? "Editing message" : replyTo ? `Replying to ${replyTo.fromMe ? "yourself" : replyTo.sender?.name || "message"}` : null;
  const barText = editing ? editing.text : replyTo?.preview;

  return (
    <div className="border-t border-zinc-200/70 bg-zinc-50 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-3 sm:pb-2">
      {barTitle && (
        <div className="mb-2 flex items-start gap-2 rounded-xl border-l-4 border-brand-500 bg-white px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-brand-700">{barTitle}</p>
            <p className="truncate text-sm text-zinc-600">{barText}</p>
          </div>
          <button type="button" onClick={cancelBar} aria-label="Cancel" className="text-zinc-400 hover:text-zinc-700">
            <CloseIcon size={18} />
          </button>
        </div>
      )}

      {file && (
        <div className="mb-2 flex items-center gap-3 rounded-xl bg-white px-3 py-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img src={preview} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="text-2xl">📄</span>}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{file.name}</p>
            <p className="text-xs text-zinc-500">{formatSize(file.size)} · the text below is sent as caption</p>
          </div>
          <button type="button" onClick={() => attach(null)} aria-label="Remove file" className="text-zinc-400 hover:text-zinc-700">
            <CloseIcon size={18} />
          </button>
        </div>
      )}

      {progress !== null && (
        <div className="mb-2 rounded-xl bg-white px-3 py-2">
          <div className="flex justify-between text-xs font-semibold text-zinc-600">
            <span>{progress < 100 ? "Uploading…" : "Sending to WhatsApp…"}</span>
            <span>{progress}%</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100">
            <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {error && <p className="mb-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      <div className="flex items-end gap-1.5">
        {!editing && (
          <>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              aria-label="Attach a file"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-800"
            >
              <PaperclipIcon />
            </button>
            <input ref={fileInput} type="file" hidden onChange={(e) => attach(e.target.files?.[0] ?? null)} />
          </>
        )}
        <textarea
          ref={input}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={file ? "Add a caption" : "Type a message"}
          className="max-h-37.5 min-h-11 flex-1 resize-none rounded-3xl border border-zinc-200 bg-white px-4 py-2.5 text-base outline-none focus:border-brand-700 sm:text-sm"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || (!text.trim() && !file)}
          aria-label={editing ? "Save edit" : "Send"}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-700 text-snow transition hover:bg-brand-800 disabled:opacity-40"
        >
          {editing ? "✓" : <SendIcon />}
        </button>
      </div>
    </div>
  );
}
