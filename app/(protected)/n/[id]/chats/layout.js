"use client";

import { useParams } from "next/navigation";
import RequirePermission from "@/components/RequirePermission";
import ChatList from "@/components/inbox/ChatList";

// Inbox of one number. Laptop: chat list left, open chat right. Phone: the list, or the open chat full screen.
export default function ChatsLayout({ children }) {
  const { id, chatId } = useParams();

  return (
    <RequirePermission permission="inbox.view">
      <div className="mx-auto flex h-full w-full max-w-6xl min-h-0 sm:px-6 sm:py-4">
        <div className="flex min-h-0 w-full overflow-hidden bg-white sm:rounded-2xl sm:border sm:border-zinc-200/80 sm:shadow-card">
          <aside className={`${chatId ? "hidden md:flex" : "flex"} min-h-0 w-full flex-col border-zinc-200/70 md:w-[360px] md:shrink-0 md:border-r`}>
            <ChatList accountId={id} activeChatId={chatId} />
          </aside>
          <section className={`${chatId ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-1 flex-col`}>{children}</section>
        </div>
      </div>
    </RequirePermission>
  );
}
