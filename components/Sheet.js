"use client";

import { useEffect } from "react";
import { CloseIcon } from "./Icons";

// Bottom sheet on phones, centered dialog on larger screens
export default function Sheet({ title, onClose, busy = false, children, footer, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose, busy]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:px-4" onClick={busy ? undefined : onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-white shadow-float sm:max-h-[85dvh] sm:rounded-3xl ${wide ? "sm:max-w-xl" : "sm:max-w-md"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} disabled={busy} aria-label="Close" className="btn-ghost -mr-2 h-10 w-10 px-0">
            <CloseIcon size={20} />
          </button>
        </div>
        <div className="overflow-y-auto px-6 pb-4">{children}</div>
        {footer && (
          <div className="border-t border-zinc-100 px-6 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-4">{footer}</div>
        )}
      </div>
    </div>
  );
}
