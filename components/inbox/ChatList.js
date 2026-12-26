"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useSocketEvent } from "@/lib/useSocketEvent";
import Avatar from "@/components/Avatar";
import { PlusIcon, UsersIcon } from "@/components/Icons";
import { useSession } from "@/lib/session";
import { useWorkspaceAccount } from "@/lib/workspace";
import NewChatSheet from "./NewChatSheet";
import { chatName, formatListTime } from "./format";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "groups", label: "Groups" },
];

const byNewest = (a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt);

// Left column of the inbox: search, filters and the chats of one number (live)
export default function ChatList({ accountId, activeChatId }) {
  const { can } = useSession();
  const account = useWorkspaceAccount();
  const [newChat, setNewChat] = useState(false);
  const canStart = can("messages.new") && account.status === "connected";
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState(""); // search text after a short pause
  const [data, setData] = useState({ chats: null, hasMore: false, unreadChats: 0 });
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let ignore = false;
    const params = new URLSearchParams({ filter, search: query });
    api(`/inbox/${accountId}/chats?${params}`)
      .then((d) => {
        if (ignore) return;
        setData({ chats: d.chats, hasMore: d.hasMore, unreadChats: d.unreadChats });
        setError("");
      })
      .catch((err) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, [accountId, filter, query, reloadKey]);

  async function loadMore() {
    const last = data.chats.at(-1);
    const params = new URLSearchParams({ filter, search: query, before: last.lastMessageAt });
    const d = await api(`/inbox/${accountId}/chats?${params}`);
    setData((prev) => ({ ...prev, chats: [...prev.chats, ...d.chats], hasMore: d.hasMore }));
  }

  // Live: a chat changed (new message, unread, name). Keep the list sorted and the filter honest.
  useSocketEvent("inbox:chat", (chat) => {
    if (chat.accountId !== accountId) return;
    setData((prev) => {
      if (!prev.chats) return prev;
      const others = prev.chats.filter((c) => c.id !== chat.id);
      const was = prev.chats.find((c) => c.id === chat.id);
      const unreadChats = prev.unreadChats + (chat.unreadCount > 0 ? 1 : 0) - (was?.unreadCount > 0 ? 1 : 0);
      const fits =
        chat.lastMessageAt &&
        (filter !== "unread" || chat.unreadCount > 0 || chat.id === activeChatId) &&
        (filter !== "groups" || chat.type === "group") &&
        (!query || chatName(chat).toLowerCase().includes(query.toLowerCase()) || chat.phone?.includes(query.replace(/\D/g, "") || "-"));
      return { ...prev, unreadChats: Math.max(0, unreadChats), chats: fits ? [...others, chat].sort(byNewest) : others };
    });
  });
  useSocketEvent("inbox:chat-removed", ({ id }) => setData((prev) => ({ ...prev, chats: prev.chats?.filter((c) => c.id !== id) ?? null })));
  // History import finished: reload everything
  useSocketEvent("inbox:refresh", (d) => d.accountId === accountId && setReloadKey((k) => k + 1));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-3 border-b border-zinc-100 p-3">
        <div className="flex gap-2">
          <input type="search" placeholder="Search name or number" value={search} onChange={(e) => setSearch(e.target.value)} className="input" />
          {canStart && (
            <button type="button" onClick={() => setNewChat(true)} aria-label="New chat" title="New chat" className="btn-primary w-12 shrink-0 px-0 sm:w-10">
              <PlusIcon size={20} strokeWidth={2.4} />
            </button>
          )}
        </div>
        <div className="flex gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                filter === f.key ? "bg-brand-100 text-brand-800" : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
              }`}
            >
              {f.label}
              {f.key === "unread" && data.unreadChats > 0 && (
                <span className="rounded-full bg-brand-500 px-1.5 text-xs text-snow">{data.unreadChats}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && <p className="m-3 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-600">{error}</p>}
        {!data.chats && !error && <ListSkeleton />}
        {data.chats?.length === 0 && (
          <p className="px-6 py-12 text-center text-sm text-zinc-500">
            {query ? "No chat matches your search." : filter === "unread" ? "No unread chats." : "No chats yet. New messages show up here."}
          </p>
        )}
        {data.chats?.map((chat) => (
          <ChatRow key={chat.id} chat={chat} accountId={accountId} active={chat.id === activeChatId} />
        ))}
        {data.hasMore && (
          <button onClick={loadMore} className="btn-ghost my-2 w-full">
            Load more chats
          </button>
        )}
      </div>
      {newChat && <NewChatSheet accountId={accountId} onClose={() => setNewChat(false)} />}
    </div>
  );
}

function ChatRow({ chat, accountId, active }) {
  const last = chat.lastMessage;
  const prefix = last?.fromMe ? "You: " : chat.type === "group" && last?.senderName ? `${last.senderName}: ` : "";
  const unread = chat.unreadCount > 0;

  return (
    <Link
      href={`/n/${accountId}/chats/${chat.id}`}
      className={`flex items-center gap-3 border-b border-zinc-100/70 px-3 py-3 transition ${active ? "bg-brand-50" : "hover:bg-zinc-50"}`}
    >
      {chat.type === "group" ? (
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-zinc-200 text-zinc-600">
          <UsersIcon size={22} />
        </span>
      ) : (
        <Avatar name={chatName(chat)} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate font-semibold">{chatName(chat)}</span>
          <span className={`ml-auto shrink-0 text-xs ${unread ? "font-semibold text-brand-600" : "text-zinc-400"}`}>
            {formatListTime(chat.lastMessageAt)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className={`truncate text-sm ${unread ? "font-medium text-zinc-800" : "text-zinc-500"}`}>
            {prefix}
            {last?.preview}
          </span>
          {unread && (
            <span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-brand-500 px-1.5 text-xs font-bold text-snow">
              {chat.unreadCount}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

function ListSkeleton() {
  return (
    <div>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-3 border-b border-zinc-100/70 px-3 py-3.5">
          <span className="h-11 w-11 animate-pulse rounded-full bg-zinc-100" />
          <div className="flex-1 space-y-2">
            <span className="block h-3.5 w-32 animate-pulse rounded bg-zinc-100" />
            <span className="block h-3 w-48 animate-pulse rounded bg-zinc-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
