import bcrypt from "bcryptjs";
import User from "./user.model.js";
import Role from "../roles/role.model.js";
import { coversPermissions } from "../roles/permissions.js";
import WaAccount from "../whatsapp/account.model.js";
import { coversAccounts } from "../whatsapp/access.js";
import { MIN_PASSWORD } from "../auth/auth.controller.js";
import { HttpError } from "../../utils/httpError.js";

// Who can touch whom: never the Super Admin, never yourself (use Profile), and only users with no
// permission and no WhatsApp number you lack (otherwise a password reset would take over a stronger account).
function canManage(actor, target) {
  if (target.isSuperAdmin) return false;
  if (target.id === actor.id) return false;
  return coversPermissions(actor, target.role?.permissions ?? []) && coversAccounts(actor, target.waAccounts ?? []);
}

function blockReason(actor, target) {
  if (target.isSuperAdmin) return "The Super Admin can't be changed here";
  if (target.id === actor.id) return "Change your own account from the Profile page";
  return "This user has permissions or WhatsApp numbers you don't have, so you can't change them";
}

async function findManageable(req) {
  const user = await User.findById(req.params.id).populate("role");
  if (!user) throw new HttpError(404, "User not found");
  if (!canManage(req.user, user)) throw new HttpError(403, blockReason(req.user, user));
  return user;
}

async function assignableRole(actor, roleId) {
  if (!roleId) throw new HttpError(400, "Role is required");
  const role = await Role.findById(roleId);
  if (!role) throw new HttpError(400, "Role not found");
  if (!coversPermissions(actor, role.permissions)) {
    throw new HttpError(403, "You can't give a role with permissions you don't have yourself");
  }
  return role;
}

async function assignableAccounts(actor, ids) {
  if (!Array.isArray(ids)) throw new HttpError(400, "WhatsApp numbers must be a list");
  const unique = [...new Set(ids.map(String))];
  const found = await WaAccount.countDocuments({ _id: { $in: unique } });
  if (found !== unique.length) throw new HttpError(400, "WhatsApp number not found");
  if (!coversAccounts(actor, unique)) throw new HttpError(403, "You can't give access to a WhatsApp number you can't use yourself");
  return unique;
}

function checkPassword(password) {
  if (!password || String(password).length < MIN_PASSWORD) {
    throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
  }
}

function withFlags(actor, user) {
  return {
    ...user.toJSON(),
    role: user.role ? { id: user.role.id, name: user.role.name } : null,
    waAccounts: (user.waAccounts ?? []).map(String),
    canManage: canManage(actor, user),
  };
}

export async function listUsers(req, res) {
  const users = await User.find().populate("role").sort({ isSuperAdmin: -1, createdAt: 1 });
  res.json({ users: users.map((u) => withFlags(req.user, u)) });
}

// Choices for the user form: only the roles and WhatsApp numbers this user may hand out
export async function formOptions(req, res) {
  const [roles, accounts] = await Promise.all([
    Role.find().sort({ name: 1 }).collation({ locale: "en" }),
    WaAccount.find().sort({ createdAt: 1 }),
  ]);
  res.json({
    roles: roles.filter((r) => coversPermissions(req.user, r.permissions)).map((r) => ({ id: r.id, name: r.name })),
    waAccounts: accounts
      .filter((a) => coversAccounts(req.user, [a.id]))
      .map((a) => ({ id: a.id, label: a.label, number: a.number })),
  });
}

export async function createUser(req, res) {
  const { name, username, email, password, roleId, waAccountIds = [] } = req.body ?? {};
  checkPassword(password);
  const role = await assignableRole(req.user, roleId);
  const waAccounts = await assignableAccounts(req.user, waAccountIds);

  const user = await User.create({
    name,
    username,
    email,
    passwordHash: await bcrypt.hash(String(password), 12),
    role: role._id,
    waAccounts,
  });
  user.role = role;
  res.status(201).json({ user: withFlags(req.user, user) });
}

export async function updateUser(req, res) {
  const user = await findManageable(req);
  const { name, username, email, roleId, active, waAccountIds } = req.body ?? {};

  if (name !== undefined) user.name = name;
  if (username !== undefined) user.username = username;
  if (email !== undefined) user.email = email;
  if (roleId !== undefined) user.role = await assignableRole(req.user, roleId);
  if (waAccountIds !== undefined) user.waAccounts = await assignableAccounts(req.user, waAccountIds);
  if (active !== undefined) {
    if (user.active && !active) user.tokenVersion += 1; // log them out everywhere
    user.active = Boolean(active);
  }
  await user.save();
  res.json({ user: withFlags(req.user, user) });
}

export async function resetPassword(req, res) {
  const user = await findManageable(req);
  checkPassword(req.body?.password);

  user.passwordHash = await bcrypt.hash(String(req.body.password), 12);
  user.tokenVersion += 1; // old logins stop working
  await user.save();
  res.json({ message: "Password reset" });
}

export async function deleteUser(req, res) {
  const user = await findManageable(req);
  await user.deleteOne();
  res.json({ message: "User deleted" });
}
