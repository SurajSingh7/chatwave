"use client";

import { useEffect, useRef, useState } from "react";

// Small dropdown: `trigger` is rendered as the button, `children(close)` as the panel content.
// Closes on outside click and Escape.
export default function Menu({ trigger, label, align = "right", className = "", children }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false); // open upwards when there's no room below
  const ref = useRef(null);

  function toggle() {
    if (!open && ref.current) {
      // Room below = until the end of the screen or of the scrolling box the menu sits in (e.g. a chat)
      let limit = window.innerHeight;
      for (let el = ref.current.parentElement; el; el = el.parentElement) {
        const { overflowY } = getComputedStyle(el);
        if (overflowY === "auto" || overflowY === "scroll") {
          limit = Math.min(limit, el.getBoundingClientRect().bottom);
          break;
        }
      }
      setUp(limit - ref.current.getBoundingClientRect().bottom < 280);
    }
    setOpen((o) => !o);
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={toggle} className={className}>
        {trigger}
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute z-40 min-w-48 overflow-hidden rounded-2xl border border-zinc-200/80 bg-white py-1.5 shadow-float ${
            up ? "bottom-full mb-2" : "top-full mt-2"
          } ${align === "right" ? "right-0" : "left-0"}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ onClick, href, danger = false, children }) {
  const cls = `flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm font-medium transition ${
    danger ? "text-red-600 hover:bg-red-50" : "text-zinc-700 hover:bg-zinc-100"
  }`;
  if (href) {
    return (
      <a href={href} role="menuitem" className={cls} onClick={onClick}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" role="menuitem" className={cls} onClick={onClick}>
      {children}
    </button>
  );
}
