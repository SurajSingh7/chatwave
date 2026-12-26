"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useSocketEvent } from "@/lib/useSocketEvent";
import Avatar from "@/components/Avatar";
import { ArrowLeftIcon, CloseIcon, UsersIcon } from "@/components/Icons";
import { formatNumber } from "@/components/whatsapp/NumberSetup";
import { useSession } from "@/lib/session";
import { useWorkspaceAccount } from "@/lib/workspace";
import ConfirmDialog from "@/components/ConfirmDialog";
import MessageBubble from "./MessageBubble";
import Composer from "./Composer";
import { chatName, dayLabel, messagePreview, sameDay } from "./format";

// The open conversation: header, messages (live), older messages on demand, read marking, reply box
export default function ChatView({ accountId, chatId }) {
  const { can } = useSession();
  const account = useWorkspaceAccount();
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [actionError, setActionError] = useState("");
  // Current time for the edit (15 min) / delete windows, refreshed every 30 s
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  const [chat, setChat] = useState(null);
  const [messages, setMessages] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [lightbox, setLightbox] = useState(null);
  const scroller = useRef(null);
  const stickToBottom = useRef(true); // follow new messages only when already at the bottom
  const keepOffset = useRef(null); // after loading older messages, keep the view where it was

  const base = `/inbox/${accountId}/chats/${chatId}`;

  const markRead = useCallback(() => {
    api(`${base}/read`, { method: "POST" }).catch(() => {});
  }, [base]);

  useEffect(() => {
    let ignore = false;
    Promise.all([api(base), api(`${base}/messages`)])
      .then(([c, m]) => {
        if (ignore) return;
        setChat(c.chat);
        setMessages(m.messages);
        setHasMore(m.hasMore);
        stickToBottom.current = true;
      })
      .catch((err) => !ignore && setError(err.message));
    markRead();
    return () => {
      ignore = true;
    };
  }, [base, markRead]);

  async function loadOlder() {
    if (!messages?.length) return;
    setLoadingOlder(true);
    const el = scroller.current;
    keepOffset.current = el.scrollHeight - el.scrollTop;
    try {
      const d = await api(`${base}/messages?before=${encodeURIComponent(messages[0].timestamp)}`);
      setMessages((prev) => [...d.messages, ...prev]);
      setHasMore(d.hasMore);
    } finally {
      setLoadingOlder(false);
    }
  }

  // Scroll: bottom on open / new messages (if the user was there), same place after loading older ones
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !messages) return;
    if (keepOffset.current != null) {
      el.scrollTop = el.scrollHeight - keepOffset.current;
      keepOffset.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  function onScroll() {
    const el = scroller.current;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 80 && hasMore && !loadingOlder) loadOlder();
  }

  // Live messages of this chat (new ones, ticks, edits, deletes, reactions, media loaded)
  useSocketEvent("inbox:message", (message) => {
    if (message.chat !== chatId) return;
    let isNew = false;
    setMessages((prev) => {
      if (!prev) return prev;
      const i = prev.findIndex((m) => m.id === message.id);
      if (i === -1) {
        isNew = true;
        return [...prev, message].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
      }
      const next = [...prev];
      next[i] = message;
      return next;
    });
    if (isNew && !message.fromMe && document.visibilityState === "visible") markRead();
  });
  useSocketEvent("inbox:chat", (c) => c.id === chatId && setChat(c));
  // A queued message whose attempt failed is taken out of the chat (the queue retries it)
  useSocketEvent("inbox:message-removed", (r) => r.chat === chatId && setMessages((prev) => prev?.filter((m) => m.id !== r.id) ?? prev));
  // Media download progress: { id, progress: 0-99 | "saving" }; cleared once the message itself updates
  const [progress, setProgress] = useState({});
  useSocketEvent("inbox:progress", (p) => p.chat === chatId && setProgress((prev) => ({ ...prev, [p.id]: p.progress })));
  useSocketEvent("inbox:message", (m) => m.media?.status !== "downloading" && setProgress((prev) => (m.id in prev ? { ...prev, [m.id]: undefined } : prev)));

  const canReply = can("inbox.reply");
  const connected = account.status === "connected";

  async function react(m, emoji) {
    setActionError("");
    try {
      await api(`/inbox/${accountId}/messages/${m.id}/react`, { method: "POST", body: { emoji } });
    } catch (err) {
      setActionError(err.message);
    }
  }

  const actions =
    canReply && connected
      ? {
          onReply: (m) => {
            setEditing(null);
            setReplyTo({ ...m, preview: messagePreview(m) });
          },
          onEdit: (m) => {
            setReplyTo(null);
            setEditing(m);
          },
          onDelete: (m) => setConfirmDelete(m),
          onReact: react,
          now,
        }
      : null;

  if (error) {
    return (
      <div className="grid h-full place-items-center px-4 text-center">
        <div>
          <p className="text-sm text-red-600">{error}</p>
          <Link href={`/n/${accountId}/chats`} className="btn-ghost mt-3 ring-1 ring-zinc-200">
            Back to chats
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-zinc-200/70 bg-white px-2 py-2 sm:px-4">
        <Link href={`/n/${accountId}/chats`} aria-label="Back to chats" className="btn-ghost h-10 w-10 shrink-0 px-0 md:hidden">
          <ArrowLeftIcon size={22} />
        </Link>
        {chat ? (
          <>
            {chat.type === "group" ? (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-zinc-200 text-zinc-600">
                <UsersIcon size={20} />
              </span>
            ) : (
              <Avatar name={chatName(chat)} size="h-10 w-10 text-sm" />
            )}
            <div className="min-w-0">
              <p className="truncate font-semibold">{chatName(chat)}</p>
              <p className="truncate text-xs text-zinc-500">{chat.type === "group" ? "Group" : formatNumber(chat.phone)}</p>
            </div>
          </>
        ) : (
          <span className="h-10 w-40 animate-pulse rounded-lg bg-zinc-100" />
        )}
      </div>

      <div ref={scroller} onScroll={onScroll} className="chat-wallpaper min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3 sm:px-6">
        {!messages && <p className="py-10 text-center text-sm text-zinc-500">Loading messages…</p>}
        {hasMore && (
          <div className="py-1 text-center">
            <button onClick={loadOlder} disabled={loadingOlder} className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-zinc-600 shadow-card">
              {loadingOlder ? "Loading…" : "Load older messages"}
            </button>
          </div>
        )}
        {messages?.length === 0 && <p className="py-10 text-center text-sm text-zinc-500">No messages yet.</p>}
        {messages?.map((m, i) => (
          <div key={m.id}>
            {(i === 0 || !sameDay(messages[i - 1].timestamp, m.timestamp)) && (
              <div className="my-2 text-center">
                <span className="rounded-lg bg-white/90 px-2.5 py-1 text-xs font-medium text-zinc-600 shadow-card">{dayLabel(m.timestamp)}</span>
              </div>
            )}
            <MessageBubble message={m} accountId={accountId} isGroup={chat?.type === "group"} onOpenImage={setLightbox} actions={actions} progress={progress[m.id]} />
          </div>
        ))}
      </div>

      {actionError && <p className="bg-red-50 px-4 py-2 text-sm text-red-600">{actionError}</p>}
      {!canReply ? (
        <FooterNote>You can read this chat but not reply.</FooterNote>
      ) : !connected ? (
        <FooterNote>{account.label} is not connected to WhatsApp, so messages can&apos;t be sent right now.</FooterNote>
      ) : (
        <Composer
          key={editing?.id ?? "new"}
          base={base}
          accountId={accountId}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          editing={editing}
          onCancelEdit={() => setEditing(null)}
          onSent={() => (stickToBottom.current = true)}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Delete for everyone?"
          message="The message is removed from this chat on every phone. The other person may already have seen it."
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => {
            await api(`/inbox/${accountId}/messages/${confirmDelete.id}`, { method: "DELETE" });
            setConfirmDelete(null);
          }}
        />
      )}

      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setLightbox(null)}>
          <button className="absolute top-4 right-4 text-white" aria-label="Close">
            <CloseIcon size={28} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Photo" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      )}
    </div>
  );
}

function FooterNote({ children }) {
  return <div className="border-t border-zinc-200/70 bg-zinc-50 px-4 py-3 text-center text-sm text-zinc-500">{children}</div>;
}
