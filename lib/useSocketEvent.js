"use client";

import { useEffect, useRef } from "react";
import { getSocket } from "./socket";

// Subscribes to a Socket.IO event for the lifetime of the component (latest handler is always used)
export function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const socket = getSocket();
    const listener = (payload) => ref.current(payload);
    socket.on(event, listener);
    return () => socket.off(event, listener);
  }, [event]);
}
