"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import Sheet from "@/components/Sheet";

// "+ New chat": a number is checked on WhatsApp, then its chat opens (existing or new)
export default function NewChatSheet({ accountId, onClose }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { chat } = await api(`/inbox/${accountId}/chats/new`, { method: "POST", body: { phone } });
      onClose();
      router.push(`/n/${accountId}/chats/${chat.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Sheet
      title="New chat"
      onClose={onClose}
      busy={busy}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" form="new-chat-form" disabled={busy} className="btn-primary">
            {busy ? "Checking…" : "Open chat"}
          </button>
        </div>
      }
    >
      <form id="new-chat-form" onSubmit={handleSubmit}>
        <label className="label" htmlFor="new-chat-phone">
          WhatsApp number
        </label>
        <input
          id="new-chat-phone"
          type="tel"
          inputMode="numeric"
          required
          autoFocus
          placeholder="919876543210"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="input mt-1.5"
        />
        <p className="mt-1 text-xs text-zinc-500">Country code first (India: 91), then the number. We check it&apos;s on WhatsApp first.</p>
        {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
      </form>
    </Sheet>
  );
}
