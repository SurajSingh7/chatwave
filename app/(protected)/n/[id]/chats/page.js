"use client";

import { useWorkspaceAccount } from "@/lib/workspace";
import { ChatIcon } from "@/components/Icons";

// Right side on a laptop while no chat is open
export default function NoChatOpen() {
  const account = useWorkspaceAccount();
  return (
    <div className="chat-wallpaper grid h-full place-items-center px-6 text-center">
      <div>
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-white text-brand-700 shadow-card">
          <ChatIcon size={30} />
        </span>
        <p className="mt-4 text-lg font-semibold">{account.label}</p>
        <p className="mt-1 text-sm text-zinc-500">Pick a chat on the left to read it.</p>
      </div>
    </div>
  );
}
