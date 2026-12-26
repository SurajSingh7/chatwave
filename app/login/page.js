"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { LogoMark } from "@/components/Logo";

export default function LoginPage() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api("/auth/login", { method: "POST", body: { identifier, password, remember } });
      // Full load so the protected layout starts with a fresh session
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/home";
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <main
      className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-12"
      style={{ paddingTop: "calc(3rem + env(safe-area-inset-top))", paddingBottom: "calc(3rem + env(safe-area-inset-bottom))" }}
    >
      {/* WhatsApp-style green band behind the card */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-brand-700" />

      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center text-snow">
          <span className="rounded-2xl ring-4 ring-white/25">
            <LogoMark size="h-16 w-16" iconSize={32} />
          </span>
          <p className="mt-3 text-2xl font-semibold tracking-tight">ChatWave</p>
          <p className="mt-0.5 text-sm text-white/80">WhatsApp, from one dashboard</p>
        </div>

        <form onSubmit={handleSubmit} className="card p-6 shadow-float">
          <h1 className="text-xl font-semibold">Welcome back</h1>
          <p className="mt-1 text-sm text-zinc-500">Log in to continue</p>

          <label className="label mt-6" htmlFor="identifier">
            Username or email
          </label>
          <input
            id="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="input mt-1.5"
          />

          <label className="label mt-4" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input mt-1.5"
          />

          <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-5 w-5 shrink-0 cursor-pointer rounded-md accent-brand-700"
            />
            <span className="text-sm">
              Remember me
              <span className="block text-xs font-normal text-zinc-500">
                {remember ? "Stay logged in for 90 days" : "Log out when the browser is closed"}
              </span>
            </span>
          </label>

          {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}

          <button type="submit" disabled={loading} className="btn-primary mt-5 w-full">
            {loading ? "Logging in..." : "Log in"}
          </button>
        </form>
      </div>
    </main>
  );
}
