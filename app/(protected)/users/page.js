"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import PageHeader, { Page } from "@/components/PageHeader";
import RequirePermission from "@/components/RequirePermission";
import Avatar from "@/components/Avatar";
import Sheet from "@/components/Sheet";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ChevronRightIcon, LockIcon, PlusIcon } from "@/components/Icons";

const MIN_PASSWORD = 8;

function formatDate(value) {
  if (!value) return "Never";
  return new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
}

export default function UsersPage() {
  return (
    <RequirePermission permission="users.manage">
      <UsersList />
    </RequirePermission>
  );
}

function UsersList() {
  const { user: me } = useSession();
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState([]);
  const [numbers, setNumbers] = useState([]); // WhatsApp numbers this admin may hand out
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null = closed, {} = new user, user = edit

  useEffect(() => {
    let ignore = false;
    Promise.all([api("/users"), api("/users/options")])
      .then(([u, r]) => {
        if (ignore) return;
        setUsers(u.users);
        setRoles(r.roles);
        setNumbers(r.waAccounts);
      })
      .catch((err) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, []);

  function saved(user) {
    setUsers((list) => {
      const exists = list.some((u) => u.id === user.id);
      return exists ? list.map((u) => (u.id === user.id ? user : u)) : [...list, user];
    });
  }

  return (
    <Page>
      <PageHeader
        title="Users"
        subtitle={users ? `${users.length} user${users.length === 1 ? "" : "s"}` : " "}
        action={
          <button onClick={() => setEditing({})} disabled={!roles.length} className="btn-primary" title={roles.length ? undefined : "Create a role first"}>
            <PlusIcon size={18} strokeWidth={2.4} />
            Add user
          </button>
        }
      />

      {error && <p className="mb-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}

      {!users && !error && <ListSkeleton />}

      {users && (
        <ul className="card divide-y divide-zinc-100 overflow-hidden">
          {users.map((u) => {
            const tag = u.isSuperAdmin ? "Super Admin" : u.id === me.id ? "You" : null;
            const row = (
              <>
                <Avatar name={u.name} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2">
                    <span className="truncate font-semibold">{u.name}</span>
                    {tag && <span className="badge bg-brand-100 text-brand-800">{tag}</span>}
                    {!u.active && <span className="badge bg-red-50 text-red-600">Disabled</span>}
                  </p>
                  <p className="truncate text-sm text-zinc-500">
                    @{u.username} · {u.email}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {u.role?.name ?? (u.isSuperAdmin ? "All permissions" : "No role")} ·{" "}
                    {u.isSuperAdmin ? "All numbers" : `${u.waAccounts.length} number${u.waAccounts.length === 1 ? "" : "s"}`} · Last login:{" "}
                    {formatDate(u.lastLoginAt)}
                  </p>
                </div>
              </>
            );
            return (
              <li key={u.id}>
                {u.canManage ? (
                  <button onClick={() => setEditing(u)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-zinc-50">
                    {row}
                    <ChevronRightIcon size={20} className="shrink-0 text-zinc-400" />
                  </button>
                ) : (
                  <div className="flex items-center gap-3 px-4 py-3.5" title="You can't change this user">
                    {row}
                    <LockIcon size={18} className="shrink-0 text-zinc-300" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <UserSheet
          user={editing.id ? editing : null}
          roles={roles}
          numbers={numbers}
          onClose={() => setEditing(null)}
          onSaved={(u) => {
            saved(u);
            setEditing(null);
          }}
          onDeleted={(id) => {
            setUsers((list) => list.filter((u) => u.id !== id));
            setEditing(null);
          }}
        />
      )}
    </Page>
  );
}

function ListSkeleton() {
  return (
    <div className="card divide-y divide-zinc-100">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-4">
          <span className="h-11 w-11 animate-pulse rounded-full bg-zinc-100" />
          <div className="flex-1 space-y-2">
            <span className="block h-3.5 w-32 animate-pulse rounded bg-zinc-100" />
            <span className="block h-3 w-48 animate-pulse rounded bg-zinc-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

function UserSheet({ user, roles, numbers, onClose, onSaved, onDeleted }) {
  const isNew = !user;

  const [form, setForm] = useState({
    name: user?.name ?? "",
    username: user?.username ?? "",
    email: user?.email ?? "",
    roleId: user?.role?.id ?? roles[0]?.id ?? "",
    active: user?.active ?? true,
    waAccountIds: user?.waAccounts ?? [],
    password: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMessage, setPwMessage] = useState({ ok: false, text: "" });
  const [confirmDelete, setConfirmDelete] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function handleSave(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { password, ...fields } = form;
      const body = isNew ? { ...fields, password } : fields;
      if (isNew) delete body.active;
      const data = isNew ? await api("/users", { method: "POST", body }) : await api(`/users/${user.id}`, { method: "PATCH", body });
      onSaved(data.user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function handleResetPassword() {
    setPwMessage({ ok: false, text: "" });
    try {
      await api(`/users/${user.id}/password`, { method: "POST", body: { password: newPassword } });
      setNewPassword("");
      setPwMessage({ ok: true, text: "Password reset. The user is logged out everywhere." });
    } catch (err) {
      setPwMessage({ ok: false, text: err.message });
    }
  }

  return (
    <>
      <Sheet
        title={isNew ? "Add user" : "Edit user"}
        onClose={onClose}
        busy={busy}
        footer={
          <div className="flex items-center gap-2">
            {!isNew && (
              <button type="button" onClick={() => setConfirmDelete(true)} disabled={busy} className="btn-danger -ml-3">
                Delete
              </button>
            )}
            <button type="button" onClick={onClose} disabled={busy} className="btn-ghost ml-auto">
              Cancel
            </button>
            <button type="submit" form="user-form" disabled={busy} className="btn-primary">
              {busy ? "Saving…" : isNew ? "Add user" : "Save"}
            </button>
          </div>
        }
      >
        <form id="user-form" onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="label" htmlFor="u-name">
              Name
            </label>
            <input id="u-name" required value={form.name} onChange={set("name")} className="input mt-1.5" />
          </div>
          <div>
            <label className="label" htmlFor="u-username">
              Username
            </label>
            <input
              id="u-username"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={form.username}
              onChange={set("username")}
              className="input mt-1.5"
            />
            <p className="mt-1 text-xs text-zinc-500">3–30 characters: letters, numbers, dot, underscore</p>
          </div>
          <div>
            <label className="label" htmlFor="u-email">
              Email
            </label>
            <input id="u-email" type="email" required value={form.email} onChange={set("email")} className="input mt-1.5" />
          </div>
          {isNew && (
            <div>
              <label className="label" htmlFor="u-password">
                Password
              </label>
              <input
                id="u-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD}
                value={form.password}
                onChange={set("password")}
                className="input mt-1.5"
              />
              <p className="mt-1 text-xs text-zinc-500">At least {MIN_PASSWORD} characters</p>
            </div>
          )}
          <div>
            <label className="label" htmlFor="u-role">
              Role
            </label>
            <select id="u-role" required value={form.roleId} onChange={set("roleId")} className="input mt-1.5">
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className="label">WhatsApp numbers</legend>
            {numbers.length === 0 ? (
              <p className="mt-1 text-sm text-zinc-500">No numbers you can give yet. Add them on the WhatsApp page.</p>
            ) : (
              <div className="mt-1 space-y-1">
                {numbers.map((n) => (
                  <label key={n.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 select-none hover:bg-zinc-50">
                    <input
                      type="checkbox"
                      checked={form.waAccountIds.includes(n.id)}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          waAccountIds: e.target.checked ? [...f.waAccountIds, n.id] : f.waAccountIds.filter((id) => id !== n.id),
                        }))
                      }
                      className="h-5 w-5 shrink-0 accent-brand-700"
                    />
                    <span className="text-sm">
                      {n.label}
                      {n.number && <span className="ml-2 text-xs font-normal text-zinc-500">+{n.number}</span>}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <p className="mt-1 text-xs text-zinc-500">The user only sees chats and the queue of these numbers.</p>
          </fieldset>
          {!isNew && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 select-none">
              <input type="checkbox" checked={form.active} onChange={set("active")} className="h-5 w-5 shrink-0 accent-brand-700" />
              <span className="text-sm">
                Active
                <span className="block text-xs font-normal text-zinc-500">
                  {form.active ? "Can log in" : "Can't log in. Logged out everywhere on save."}
                </span>
              </span>
            </label>
          )}
          {error && <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
        </form>

        {!isNew && (
          <div className="mt-6 border-t border-zinc-100 pt-5">
            <p className="label">Reset password</p>
            <div className="mt-1.5 flex gap-2">
              <input
                type="password"
                autoComplete="new-password"
                placeholder={`New password (min ${MIN_PASSWORD})`}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="input"
              />
              <button type="button" onClick={handleResetPassword} disabled={newPassword.length < MIN_PASSWORD} className="btn-ghost shrink-0 ring-1 ring-zinc-200">
                Reset
              </button>
            </div>
            {pwMessage.text && <p className={`mt-2 text-sm ${pwMessage.ok ? "text-brand-700" : "text-red-600"}`}>{pwMessage.text}</p>}
          </div>
        )}
      </Sheet>

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${user.name}?`}
          message="They won't be able to log in again. To only block them for now, turn off Active instead."
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await api(`/users/${user.id}`, { method: "DELETE" });
            onDeleted(user.id);
          }}
        />
      )}
    </>
  );
}
