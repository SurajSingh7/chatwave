// The fixed list of permissions. The roles page builds its checkboxes from this list.
export const PERMISSIONS = [
  { key: "inbox.view", label: "View inbox", group: "Inbox" },
  { key: "inbox.reply", label: "Reply in inbox", group: "Inbox" },
  { key: "messages.new", label: "Message a new number", group: "Inbox" },
  { key: "queue.manage", label: "Manage send queue", group: "Queue" },
  { key: "connection.manage", label: "Manage WhatsApp connection", group: "Admin" },
  { key: "users.manage", label: "Manage users", group: "Admin" },
  { key: "roles.manage", label: "Manage roles", group: "Admin" },
  { key: "apikeys.manage", label: "Manage API keys", group: "Admin" },
  { key: "settings.manage", label: "Manage settings", group: "Admin" },
];

export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

// Permissions of a logged-in user (Super Admin has all of them, without a role)
export function permissionsOf(user) {
  if (user.isSuperAdmin) return [...PERMISSION_KEYS];
  if (!user.role) return [];
  return user.role.permissions.filter((p) => PERMISSION_KEYS.includes(p));
}

// A user may only hand out or edit a set of permissions they have themselves (no privilege escalation)
export function coversPermissions(actor, permissions) {
  if (actor.isSuperAdmin) return true;
  const own = new Set(permissionsOf(actor));
  return permissions.every((p) => own.has(p));
}
