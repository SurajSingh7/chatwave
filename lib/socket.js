"use client";

import { io } from "socket.io-client";
import { directToken } from "./backend";

let socket = null;

// One Socket.IO connection per tab, to this same site. The auth callback runs on every (re)connect
// and fetches a fresh short-lived token.
export function getSocket() {
  if (!socket) {
    socket = io({
      transports: ["websocket"],
      auth: (cb) => {
        directToken()
          .then((token) => cb({ token }))
          .catch(() => cb({}));
      },
    });
  }
  return socket;
}
