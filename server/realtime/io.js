import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import User from "../modules/users/user.model.js";
import WaAccount from "../modules/whatsapp/account.model.js";
import { permissionsOf } from "../modules/roles/permissions.js";
import { allowedAccountIds } from "../modules/whatsapp/access.js";
import { DIRECT_TOKEN_PURPOSE } from "../middleware/auth.js";

// Rooms: every logged-in user joins "all"; one room per permission ("perm:connection.manage", ...)
// and per WhatsApp number the user may use: "wa:<accountId>" (status) and "inbox:<accountId>" (chats).
export const ROOM_ALL = "all";
export const permRoom = (permission) => `perm:${permission}`;
export const accountRoom = (accountId) => `wa:${accountId}`;
// Chats and messages of a number: only users with inbox.view who may use that number
export const inboxRoom = (accountId) => `inbox:${accountId}`;
// Send queue of a number: users with queue.manage who may use that number
export const queueRoom = (accountId) => `queue:${accountId}`;

let io = null;

// Socket.IO runs on the same server as the pages. The browser authenticates with a short-lived token
// from GET /api/auth/direct-token (sent on every (re)connect).
// Rooms are fixed at connect time: after a change (new number, other access) the browser reconnects.
export function initRealtime(httpServer) {
  // destroyUpgrade: false — other websocket upgrades (Next.js hot reload) are passed on in server.js
  io = new Server(httpServer, { cors: { origin: env.appUrl, credentials: true }, destroyUpgrade: false });

  io.use(async (socket, next) => {
    try {
      const payload = jwt.verify(String(socket.handshake.auth?.token ?? ""), env.jwtSecret);
      if (payload.purpose !== DIRECT_TOKEN_PURPOSE) throw new Error("wrong token");
      const user = await User.findById(payload.sub).populate("role");
      if (!user || !user.active || user.tokenVersion !== payload.tv) throw new Error("user gone");
      const allowed = allowedAccountIds(user);
      socket.data.permissions = permissionsOf(user);
      socket.data.accountIds = allowed ?? (await WaAccount.find({}, { _id: 1 }).lean()).map((a) => a._id.toString());
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(ROOM_ALL);
    for (const permission of socket.data.permissions) socket.join(permRoom(permission));
    const inbox = socket.data.permissions.includes("inbox.view");
    const queue = socket.data.permissions.includes("queue.manage");
    for (const accountId of socket.data.accountIds) {
      socket.join(accountRoom(accountId));
      if (inbox) socket.join(inboxRoom(accountId));
      if (queue) socket.join(queueRoom(accountId));
    }
  });

  return io;
}

export function emitTo(room, event, payload) {
  io?.to(room).emit(event, payload);
}
