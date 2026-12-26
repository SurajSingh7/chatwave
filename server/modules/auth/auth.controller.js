import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../users/user.model.js";
import { env } from "../../config/env.js";
import { AUTH_COOKIE, DIRECT_TOKEN_PURPOSE, authCookieOptions as cookieOptions } from "../../middleware/auth.js";
import { permissionsOf } from "../roles/permissions.js";
import { allowedAccountIds } from "../whatsapp/access.js";
import { HttpError } from "../../utils/httpError.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const REMEMBER_DAYS = 90;
const SESSION_HOURS = 12; // without "Remember me": cookie dies with the browser session, token after 12h
export const MIN_PASSWORD = 8;

function setAuthCookie(res, user, remember) {
  // rm = the "Remember me" choice, kept so a re-issued token (after a password change) keeps the same lifetime
  const token = jwt.sign({ sub: user.id, tv: user.tokenVersion, rm: remember }, env.jwtSecret, {
    expiresIn: remember ? `${REMEMBER_DAYS}d` : `${SESSION_HOURS}h`,
  });
  // No maxAge = session cookie (removed when the browser is fully closed)
  res.cookie(AUTH_COOKIE, token, remember ? { ...cookieOptions, maxAge: REMEMBER_DAYS * DAY_MS } : cookieOptions);
}

// What the frontend needs to know about the logged-in user
export function sessionUser(user) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    isSuperAdmin: user.isSuperAdmin,
    role: user.role ? { id: user.role.id, name: user.role.name } : null,
    permissions: permissionsOf(user),
    waAccounts: allowedAccountIds(user), // null = all numbers
  };
}

export async function login(req, res) {
  const { identifier, password } = req.body ?? {};
  const remember = req.body?.remember === true;
  if (!identifier || !password) throw new HttpError(400, "Username/email and password are required");

  // One field for both: an "@" means email
  const value = String(identifier).toLowerCase().trim();
  const user = await User.findOne(value.includes("@") ? { email: value } : { username: value }).populate("role");
  const valid = user && (await bcrypt.compare(String(password), user.passwordHash));
  if (!valid) throw new HttpError(401, "Invalid username/email or password");
  if (!user.active) throw new HttpError(403, "Your account is disabled");

  user.lastLoginAt = new Date();
  await user.save();

  setAuthCookie(res, user, remember);
  res.json({ user: sessionUser(user) });
}

export function logout(_req, res) {
  res.clearCookie(AUTH_COOKIE, cookieOptions);
  res.json({ message: "Logged out" });
}

export function me(req, res) {
  res.json({ user: sessionUser(req.user) });
}

// Short-lived token for Socket.IO and direct uploads (they can't use the cookie, see middleware/auth.js)
export function directToken(req, res) {
  const token = jwt.sign({ sub: req.user.id, tv: req.user.tokenVersion, purpose: DIRECT_TOKEN_PURPOSE }, env.jwtSecret, { expiresIn: "5m" });
  res.json({ token });
}

// Own name / username / email. The Super Admin's email comes from .env.
export async function updateProfile(req, res) {
  const user = req.user;
  const { name, username, email } = req.body ?? {};
  if (name !== undefined) user.name = name;
  if (username !== undefined) user.username = username;
  if (email !== undefined && !user.isSuperAdmin) user.email = email;
  await user.save();
  res.json({ user: sessionUser(user) });
}

export async function changePassword(req, res) {
  const user = req.user;
  if (user.isSuperAdmin) throw new HttpError(400, "The Super Admin password is set in the backend .env file");

  const { currentPassword, newPassword } = req.body ?? {};
  if (!currentPassword || !newPassword) throw new HttpError(400, "Current and new password are required");
  if (String(newPassword).length < MIN_PASSWORD) throw new HttpError(400, `New password must be at least ${MIN_PASSWORD} characters`);
  if (!(await bcrypt.compare(String(currentPassword), user.passwordHash))) throw new HttpError(400, "Current password is wrong");

  user.passwordHash = await bcrypt.hash(String(newPassword), 12);
  user.tokenVersion += 1; // logs out other devices
  await user.save();

  // Keep this device logged in with a fresh token
  setAuthCookie(res, user, req.remember);
  res.json({ message: "Password changed" });
}
