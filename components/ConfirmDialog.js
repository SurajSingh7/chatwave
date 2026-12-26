"use client";

import { useState } from "react";

// Small "are you sure?" dialog for destructive actions. onConfirm may throw; the error is shown.
export default function ConfirmDialog({ title, message, confirmLabel = "Delete", onCancel, onConfirm }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleConfirm() {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:px-4" onClick={busy ? undefined : onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        className="w-full rounded-t-3xl bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-float sm:max-w-sm sm:rounded-3xl sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-semibold">{title}</h2>
        {message && <p className="mt-1 text-sm text-zinc-500">{message}</p>}
        {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}

        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <button onClick={onCancel} disabled={busy} className="btn-ghost min-h-12 ring-1 ring-zinc-200 sm:min-h-10">
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={busy}
            className="min-h-12 rounded-xl bg-red-500 px-4 text-sm font-semibold text-snow transition hover:opacity-90 active:scale-[0.98] disabled:opacity-60 sm:min-h-10"
          >
            {busy ? "Please wait…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
