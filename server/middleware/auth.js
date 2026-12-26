import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import User from "../modules/users/user.model.js";
import { permissionsOf } from "../modules/roles/permissions.js";
import { HttpError } from "../utils/httpError.js";

export const AUTH_COOKIE = "chatwave_token";

export const authCookieOptions = {
  httpOnly: true,
  // https only when the site runs on https (so a plain-http trial run can still log in)
  secure: env.appUrl.startsWith("https://"),
  sameSite: "lax",
  path: "/",
};

// Short-lived token for calls that go straight from the browser to the backend (Socket.IO, file uploads):
// the frontend domain's cookie isn't sent there. Valid 5 minutes, sent as "Authorization: Bearer <token>".
export const DIRECT_TOKEN_PURPOSE = "direct";
const DIRECT_PATHS = ["/api/inbox/", "/api/queue/"];

// Verifies the cookie (or a direct token) and loads the user fresh from the DB on every request, so a role
// change, a disabled account or a password reset takes effect at once.
export async function requireAuth(req, res, next) {
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
  const token = bearer ?? req.cookies?.[AUTH_COOKIE];
  if (!token) throw new HttpError(401, "Not logged in");

  const fail = (message) => {
    // Clear the stale cookie so the frontend proxy doesn't bounce /login -> /home
    if (!bearer) res.clearCookie(AUTH_COOKIE, authCookieOptions);
    throw new HttpError(401, message);
  };

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    fail("Session expired, please log in again");
  }
  // Cookie = login token (no purpose); header = direct token only, and only where files are uploaded
  // (inbox, queue). So a direct token can't mint new tokens or change a password.
  if (bearer ? payload.purpose !== DIRECT_TOKEN_PURPOSE : payload.purpose) fail("Session expired, please log in again");
  if (bearer && !DIRECT_PATHS.some((p) => req.originalUrl.startsWith(p))) throw new HttpError(403, "Not allowed with this token");

  const user = await User.findById(payload.sub).populate("role");
  if (!user) fail("Session expired, please log in again");
  if (!user.active) fail("Your account is disabled");
  if (user.tokenVersion !== payload.tv) fail("Session expired, please log in again");

  req.user = user;
  req.remember = payload.rm === true;
  req.permissions = new Set(permissionsOf(user));
  next();
}

export function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.permissions?.has(permission)) throw new HttpError(403, "You don't have permission for this");
    next();
  };
}
