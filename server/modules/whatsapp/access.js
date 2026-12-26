// Which WhatsApp numbers a user may use (inbox, queue, status). Super Admin: all of them.
// Users with connection.manage can still manage (connect / log out) every number on the WhatsApp page.

export function allowedAccountIds(user) {
  if (user.isSuperAdmin) return null; // null = all
  return (user.waAccounts ?? []).map((id) => id.toString());
}

export function canUseAccount(user, accountId) {
  const allowed = allowedAccountIds(user);
  return allowed === null || allowed.includes(String(accountId));
}

// No escalation: you can only hand out numbers you can use yourself
export function coversAccounts(actor, accountIds) {
  const allowed = allowedAccountIds(actor);
  return allowed === null || accountIds.every((id) => allowed.includes(String(id)));
}
