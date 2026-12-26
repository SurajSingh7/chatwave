"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import PageHeader, { Page } from "@/components/PageHeader";
import RequirePermission from "@/components/RequirePermission";
import Sheet from "@/components/Sheet";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ChevronRightIcon, LockIcon, PlusIcon, ShieldIcon } from "@/components/Icons";

export default function RolesPage() {
  return (
    <RequirePermission permission="roles.manage">
      <RolesList />
    </RequirePermission>
  );
}

function RolesList() {
  const { refresh } = useSession();
  const [roles, setRoles] = useState(null);
  const [permissions, setPermissions] = useState([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null = closed, {} = new role, role = edit

  useEffect(() => {
    let ignore = false;
    Promise.all([api("/roles"), api("/roles/permissions")])
      .then(([r, p]) => {
        if (ignore) return;
        setRoles(r.roles);
        setPermissions(p.permissions);
      })
      .catch((err) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, []);

  async function afterChange() {
    setEditing(null);
    try {
      setRoles((await api("/roles")).roles);
    } catch (err) {
      setError(err.message);
    }
    // Editing your own role changes what you can see
    await refresh();
  }

  return (
    <Page>
      <PageHeader
        title="Roles"
        subtitle="Each role is a set of permissions"
        action={
          <button onClick={() => setEditing({})} className="btn-primary">
            <PlusIcon size={18} strokeWidth={2.4} />
            Add role
          </button>
        }
      />

      {error && <p className="mb-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}

      {roles && roles.length === 0 && (
        <div className="card px-6 py-10 text-center">
          <p className="font-semibold">No roles yet</p>
          <p className="mt-1 text-sm text-zinc-500">Add a role, then give it to users.</p>
        </div>
      )}

      {roles && roles.length > 0 && (
        <ul className="card divide-y divide-zinc-100 overflow-hidden">
          {roles.map((role) => {
            const row = (
              <>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700">
                  <ShieldIcon size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{role.name}</p>
                  <p className="text-sm text-zinc-500">
                    {role.permissions.length} permission{role.permissions.length === 1 ? "" : "s"} · {role.userCount} user
                    {role.userCount === 1 ? "" : "s"}
                  </p>
                </div>
              </>
            );
            return (
              <li key={role.id}>
                {role.canManage ? (
                  <button onClick={() => setEditing(role)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-zinc-50">
                    {row}
                    <ChevronRightIcon size={20} className="shrink-0 text-zinc-400" />
                  </button>
                ) : (
                  <div className="flex items-center gap-3 px-4 py-3.5" title="This role has permissions you don't have">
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
        <RoleSheet role={editing.id ? editing : null} permissions={permissions} onClose={() => setEditing(null)} onDone={afterChange} />
      )}
    </Page>
  );
}

function RoleSheet({ role, permissions, onClose, onDone }) {
  const { can } = useSession();
  const isNew = !role;
  const [name, setName] = useState(role?.name ?? "");
  const [selected, setSelected] = useState(() => new Set(role?.permissions ?? []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const groups = [...new Set(permissions.map((p) => p.group))];

  function toggle(key) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function handleSave(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = { name, permissions: [...selected] };
      if (isNew) await api("/roles", { method: "POST", body });
      else await api(`/roles/${role.id}`, { method: "PATCH", body });
      await onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet
        title={isNew ? "Add role" : "Edit role"}
        onClose={onClose}
        busy={busy}
        wide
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
            <button type="submit" form="role-form" disabled={busy} className="btn-primary">
              {busy ? "Saving…" : isNew ? "Add role" : "Save"}
            </button>
          </div>
        }
      >
        <form id="role-form" onSubmit={handleSave}>
          <label className="label" htmlFor="r-name">
            Role name
          </label>
          <input id="r-name" required maxLength={50} value={name} onChange={(e) => setName(e.target.value)} className="input mt-1.5" />

          <div className="mt-5 space-y-5">
            {groups.map((group) => (
              <fieldset key={group}>
                <legend className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">{group}</legend>
                <div className="mt-2 space-y-1">
                  {permissions
                    .filter((p) => p.group === group)
                    .map((p) => {
                      // You can only hand out permissions you have yourself
                      const locked = !can(p.key);
                      return (
                        <label
                          key={p.key}
                          className={`flex min-h-11 items-center gap-3 rounded-xl px-2 select-none ${locked ? "opacity-50" : "cursor-pointer hover:bg-zinc-50"}`}
                          title={locked ? "You don't have this permission yourself" : undefined}
                        >
                          <input
                            type="checkbox"
                            checked={selected.has(p.key)}
                            onChange={() => toggle(p.key)}
                            disabled={locked}
                            className="h-5 w-5 shrink-0 accent-brand-700"
                          />
                          <span className="min-w-0 flex-1 text-sm">
                            {p.label}
                            <span className="block font-mono text-xs font-normal text-zinc-400">{p.key}</span>
                          </span>
                        </label>
                      );
                    })}
                </div>
              </fieldset>
            ))}
          </div>

          {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
        </form>
      </Sheet>

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete role "${role.name}"?`}
          message={role.userCount ? `${role.userCount} user(s) have this role. Give them another role first.` : "This can't be undone."}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await api(`/roles/${role.id}`, { method: "DELETE" });
            await onDone();
          }}
        />
      )}
    </>
  );
}
