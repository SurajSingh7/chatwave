"use client";

import { useParams } from "next/navigation";
import ChatView from "@/components/inbox/ChatView";

export default function ChatPage() {
  const { id, chatId } = useParams();
  // key: a fresh view (and scroll position) for every chat
  return <ChatView key={chatId} accountId={id} chatId={chatId} />;
}
