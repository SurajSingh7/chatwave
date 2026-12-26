"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api";

const SessionContext = createContext(null);

// Loads the logged-in user once (GET /auth/me) and shares it with every protected page.
// The backend still checks permissions on every call; this is only for showing/hiding UI.
export function SessionProvider({ children }) {
  const [user, setUser] = useState(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const data = await api("/auth/me");
      setUser(data.user);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    api("/auth/me")
      .then((data) => !ignore && setUser(data.user))
      .catch((err) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, []);

  const can = useCallback((permission) => Boolean(user?.permissions.includes(permission)), [user]);

  return <SessionContext value={{ user, error, refresh, setUser, can }}>{children}</SessionContext>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
