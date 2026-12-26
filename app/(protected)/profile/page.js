"use client";

import { useState } from "react";
import Link from "next/link";
import { globalNavFor } from "@/lib/nav";
import { api, logout } from "@/lib/api";
import { useSession } from "@/lib/session";
import PageHeader, { Page } from "@/components/PageHeader";
import Avatar from "@/components/Avatar";
import { LogoutIcon } from "@/components/Icons";

const MIN_PASSWORD = 8;

export default function ProfilePage() {
  const { user } = useSession();

  return (
    <Page>
      <PageHeader title="Profile" />

      <div className="card mb-4 flex items-center gap-4 p-5">
        <Avatar name={user.name} size="h-14 w-14 text-lg" />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{user.name}</p>
          <p className="truncate text-sm text-zinc-500">
            {user.isSuperAdmin ? "Super Admin · all permissions" : `${user.role?.name ?? "No role"} · ${user.permissions.length} permissions`}
          </p>
        </div>
      </div>

      {/* Laptop: details | password side by side */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DetailsForm />
        {user.isSuperAdmin ? (
          <div className="card p-5">
            <p className="font-semibold">Password</p>
            <p className="mt-1 text-sm text-zinc-500">
              The Super Admin password is set in the backend <code className="font-mono">.env</code> file (ADMIN_PASSWORD). Change it there and
              restart the backend.
            </p>
          </div>
        ) : (
          <PasswordForm />
        )}
      </div>

      {/* Phones: the pages that don't fit in the bottom bar */}
      <PhoneLinks />

      <button onClick={logout} className="btn-danger mt-4 w-full ring-1 ring-red-100 sm:hidden">
        <LogoutIcon size={18} />
        Log out
      </button>
    </Page>
  );
}

function DetailsForm() {
  const { user, setUser } = useSession();
  const [form, setForm] = useState({ name: user.name, username: user.username, email: user.email });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ ok: false, text: "" });

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const changed = form.name !== user.name || form.username !== user.username || form.email !== user.email;

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage({ ok: false, text: "" });
    try {
      const body = user.isSuperAdmin ? { name: form.name, username: form.username } : form;
      const data = await api("/auth/profile", { method: "PATCH", body });
      setUser(data.user);
      setForm({ name: data.user.name, username: data.user.username, email: data.user.email });
      setMessage({ ok: true, text: "Saved" });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4 p-5">
      <p className="font-semibold">Your details</p>
      <div>
        <label className="label" htmlFor="p-name">
          Name
        </label>
        <input id="p-name" required value={form.name} onChange={set("name")} className="input mt-1.5" />
      </div>
      <div>
        <label className="label" htmlFor="p-username">
          Username
        </label>
        <input
          id="p-username"
          required
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={form.username}
          onChange={set("username")}
          className="input mt-1.5"
        />
      </div>
      <div>
        <label className="label" htmlFor="p-email">
          Email
        </label>
        <input
          id="p-email"
          type="email"
          required
          disabled={user.isSuperAdmin}
          value={form.email}
          onChange={set("email")}
          className="input mt-1.5"
        />
        {user.isSuperAdmin && <p className="mt-1 text-xs text-zinc-500">Set in the backend .env file (ADMIN_EMAIL)</p>}
      </div>
      <div className="flex items-center justify-end gap-3">
        {message.text && <p className={`mr-auto text-sm ${message.ok ? "text-brand-700" : "text-red-600"}`}>{message.text}</p>}
        <button type="submit" disabled={busy || !changed} className="btn-primary">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function PasswordForm() {
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ ok: false, text: "" });

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    if (form.newPassword !== form.confirm) {
      setMessage({ ok: false, text: "New passwords don't match" });
      return;
    }
    setBusy(true);
    setMessage({ ok: false, text: "" });
    try {
      await api("/auth/password", { method: "PATCH", body: { currentPassword: form.currentPassword, newPassword: form.newPassword } });
      setForm({ currentPassword: "", newPassword: "", confirm: "" });
      setMessage({ ok: true, text: "Password changed. Other devices are logged out." });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4 p-5">
      <p className="font-semibold">Change password</p>
      <div>
        <label className="label" htmlFor="pw-current">
          Current password
        </label>
        <input
          id="pw-current"
          type="password"
          autoComplete="current-password"
          required
          value={form.currentPassword}
          onChange={set("currentPassword")}
          className="input mt-1.5"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pw-new">
            New password
          </label>
          <input
            id="pw-new"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={form.newPassword}
            onChange={set("newPassword")}
            className="input mt-1.5"
          />
        </div>
        <div>
          <label className="label" htmlFor="pw-confirm">
            Repeat new password
          </label>
          <input
            id="pw-confirm"
            type="password"
            autoComplete="new-password"
            required
            value={form.confirm}
            onChange={set("confirm")}
            className="input mt-1.5"
          />
        </div>
      </div>
      <p className="text-xs text-zinc-500">At least {MIN_PASSWORD} characters</p>
      <div className="flex items-center justify-end gap-3">
        {message.text && <p className={`mr-auto text-sm ${message.ok ? "text-brand-700" : "text-red-600"}`}>{message.text}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? "Saving…" : "Change password"}
        </button>
      </div>
    </form>
  );
}

function PhoneLinks() {
  const { user } = useSession();
  const links = globalNavFor(user).filter((i) => i.notInPhoneBar);
  if (!links.length) return null;
  return (
    <div className="card mt-4 divide-y divide-zinc-100 sm:hidden">
      {links.map(({ href, label, Icon }) => (
        <Link key={href} href={href} className="flex items-center gap-3 px-5 py-3.5 font-semibold">
          <Icon size={20} className="text-zinc-500" />
          {label}
        </Link>
      ))}
    </div>
  );
}
