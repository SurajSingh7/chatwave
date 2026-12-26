import { ChatIcon, GearIcon, HomeIcon, KeyIcon, PhoneLinkIcon, QueueIcon, ShieldIcon, UserIcon, UsersIcon } from "@/components/Icons";

// Top level (header on desktop, bottom bar on phones). An item shows only with its permission (null = everyone).
// Profile sits in the avatar menu on desktop and as "Me" in the phone bottom bar. Items with notInPhoneBar
// are linked from the "Me" page on phones (a bottom bar fits about 5 items).
export const GLOBAL_NAV = [
  { href: "/home", label: "Home", Icon: HomeIcon, permission: null },
  { href: "/users", label: "Users", Icon: UsersIcon, permission: "users.manage" },
  { href: "/roles", label: "Roles", Icon: ShieldIcon, permission: "roles.manage" },
  { href: "/api-keys", label: "API keys", Icon: KeyIcon, permission: "apikeys.manage", notInPhoneBar: true },
  { href: "/settings", label: "Settings", Icon: GearIcon, permission: "settings.manage", notInPhoneBar: true },
  { href: "/profile", label: "Me", Icon: UserIcon, permission: null, phoneOnly: true },
];

// Tabs inside one number's workspace: /n/<accountId>/<path>
export const WORKSPACE_TABS = [
  { path: "chats", label: "Chats", Icon: ChatIcon, permission: "inbox.view" },
  { path: "queue", label: "Queue", Icon: QueueIcon, permission: "queue.manage" },
  { path: "number", label: "Number", Icon: PhoneLinkIcon, permission: "connection.manage" },
];

const allowed = (user) => (item) => !item.permission || user.permissions.includes(item.permission);

export function globalNavFor(user) {
  return GLOBAL_NAV.filter(allowed(user));
}

export function workspaceTabsFor(user) {
  return WORKSPACE_TABS.filter(allowed(user));
}

export const workspaceHref = (accountId, path) => `/n/${accountId}/${path}`;
