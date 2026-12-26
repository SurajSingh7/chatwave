"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api";
import { getSocket } from "./socket";

const WhatsAppContext = createContext(null);

export const STATUS_INFO = {
  connected: { label: "Connected", dot: "bg-brand-500" },
  connecting: { label: "Connecting…", dot: "bg-amber-400 animate-pulse" },
  qr_needed: { label: "Not connected", dot: "bg-red-500" },
  logged_out: { label: "Logged out", dot: "bg-red-500" },
  disconnected: { label: "Disconnected", dot: "bg-red-500" },
};

// One status for the whole app: green when every number is connected, amber while one is connecting
export function overallStatus(accounts) {
  if (!accounts?.length) return null;
  if (accounts.every((a) => a.status === "connected")) return "connected";
  if (accounts.some((a) => a.status !== "connected" && a.status !== "connecting")) return "qr_needed";
  return "connecting";
}

// Live status of the WhatsApp numbers this user can see. The list comes from the API; Socket.IO pushes
// status changes ("wa:status" per number, "wa:connection" with QR for managers) and "wa:accounts"
// when numbers are added/removed/renamed (then the list is reloaded and the socket rejoins its rooms).
export function WhatsAppProvider({ children }) {
  const [accounts, setAccounts] = useState(null);

  const reload = useCallback(
    () =>
      api("/whatsapp/accounts")
        .then((d) => setAccounts(d.accounts))
        .catch(() => {}),
    []
  );

  // Put a fresh account object into the list (from an API answer or a socket event)
  const upsert = useCallback((account) => {
    setAccounts((list) => {
      if (!list) return list;
      const i = list.findIndex((a) => a.id === account.id);
      if (i === -1) return list; // not in my list (e.g. no access); a "wa:accounts" reload brings new ones
      const next = [...list];
      next[i] = { ...next[i], ...account };
      return next;
    });
  }, []);

  useEffect(() => {
    const socket = getSocket();
    const onListChange = () => {
      reload();
      // Rooms are fixed per connection: reconnect to join the rooms of new numbers
      socket.disconnect().connect();
    };

    socket.on("wa:status", upsert);
    socket.on("wa:connection", upsert);
    socket.on("wa:accounts", onListChange);
    // (Re)connected: reload, events may have been missed meanwhile
    socket.on("connect", reload);
    if (socket.connected) reload();
    return () => {
      socket.off("wa:status", upsert);
      socket.off("wa:connection", upsert);
      socket.off("wa:accounts", onListChange);
      socket.off("connect", reload);
    };
  }, [reload, upsert]);

  return <WhatsAppContext value={{ accounts, reload, upsert }}>{children}</WhatsAppContext>;
}

export function useWhatsApp() {
  const ctx = useContext(WhatsAppContext);
  if (!ctx) throw new Error("useWhatsApp must be used inside WhatsAppProvider");
  return ctx;
}
