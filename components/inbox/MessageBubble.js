"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import Menu, { MenuItem } from "@/components/Menu";
import { ChevronDownIcon } from "@/components/Icons";
import { DELETE_WINDOW_MS, EDIT_WINDOW_MS, downloadUrl, formatDuration, formatSize, formatTime, imagePreviewUrl, nameColor } from "./format";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

// One message in the conversation, WhatsApp style. actions (when the user may reply):
// { onReply, onReact, onEdit, onDelete, now } (now: current time from the parent, for the edit/delete windows)
export default function MessageBubble({ message: m, accountId, isGroup, onOpenImage, actions, progress }) {
  const mine = m.fromMe;
  const sticker = m.type === "sticker" && !m.deleted;

  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className="group relative max-w-[85%] sm:max-w-[65%]">
        {actions && !m.deleted && <BubbleMenu m={m} mine={mine} actions={actions} />}
        <div
          className={
            sticker
              ? ""
              : `rounded-2xl px-2.5 pt-1.5 pb-1 shadow-card ${mine ? "rounded-tr-md bg-[#d9fdd3] dark:bg-[#005c4b]" : "rounded-tl-md bg-white"}`
          }
        >
          {isGroup && !mine && m.sender?.name && (
            <p className={`px-0.5 text-xs font-semibold ${nameColor(m.sender.phone || m.sender.name)}`}>{m.sender.name}</p>
          )}
          {m.quoted && !m.deleted && (
            <div className="mt-1 mb-1 rounded-lg border-l-4 border-brand-500 bg-black/5 px-2 py-1 text-xs text-zinc-600">
              <p className="line-clamp-2">{m.quoted.preview}</p>
            </div>
          )}

          {m.deleted ? (
            <p className="px-0.5 text-sm text-zinc-500 italic">🚫 This message was deleted</p>
          ) : (
            <Content m={m} accountId={accountId} onOpenImage={onOpenImage} progress={progress} />
          )}

          <p className={`flex items-center justify-end gap-1 px-0.5 text-[11px] text-zinc-500 ${sticker ? "mt-1" : ""}`}>
            {mine && m.sentByName && <span className="font-medium">{m.sentByName} ·</span>}
            {m.edited && !m.deleted && <span>Edited</span>}
            <span>{formatTime(m.timestamp)}</span>
            {mine && <Ticks status={m.status} />}
          </p>
        </div>

        {m.reactions?.length > 0 && (
          <div className={`-mt-1 flex ${mine ? "justify-end pr-2" : "pl-2"}`}>
            <span
              className="rounded-full bg-white px-1.5 py-0.5 text-xs shadow-card ring-1 ring-zinc-100"
              title={m.reactions.map((r) => `${r.byName || r.by}: ${r.emoji}`).join("\n")}
            >
              {[...new Set(m.reactions.map((r) => r.emoji))].join("")}
              {m.reactions.length > 1 && <span className="ml-1 text-zinc-500">{m.reactions.length}</span>}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// Small arrow on the bubble (hover on a laptop, always on phones): reply, react, edit, delete
function BubbleMenu({ m, mine, actions }) {
  const age = actions.now - new Date(m.timestamp).getTime();
  const canEdit = mine && m.type === "text" && age < EDIT_WINDOW_MS && m.status !== "failed";
  const canDelete = mine && age < DELETE_WINDOW_MS && m.status !== "failed";
  const myReaction = m.reactions?.find((r) => r.by === "me")?.emoji;

  return (
    <div className={`absolute top-1 z-10 ${mine ? "left-0 -translate-x-full pr-1" : "right-0 translate-x-full pl-1"}`}>
      <Menu
        label="Message actions"
        align={mine ? "right" : "left"}
        className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-zinc-500 shadow-card transition hover:text-zinc-900 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
        trigger={<ChevronDownIcon size={16} />}
      >
        {(close) => (
          <>
            <div className="flex gap-1 border-b border-zinc-100 px-2 pb-1.5">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    close();
                    actions.onReact(m, myReaction === emoji ? "" : emoji);
                  }}
                  className={`grid h-9 w-9 place-items-center rounded-full text-xl transition hover:bg-zinc-100 ${myReaction === emoji ? "bg-brand-100" : ""}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <MenuItem
              onClick={() => {
                close();
                actions.onReply(m);
              }}
            >
              Reply
            </MenuItem>
            {canEdit && (
              <MenuItem
                onClick={() => {
                  close();
                  actions.onEdit(m);
                }}
              >
                Edit
              </MenuItem>
            )}
            {canDelete && (
              <MenuItem
                danger
                onClick={() => {
                  close();
                  actions.onDelete(m);
                }}
              >
                Delete for everyone
              </MenuItem>
            )}
          </>
        )}
      </Menu>
    </div>
  );
}

function Text({ children }) {
  if (!children) return null;
  return <p className="px-0.5 text-[15px] leading-snug wrap-break-word whitespace-pre-wrap sm:text-sm">{children}</p>;
}

function Content({ m, accountId, onOpenImage, progress }) {
  switch (m.type) {
    case "text":
      return <Text>{m.text}</Text>;
    case "image":
    case "sticker":
    case "video":
    case "gif":
    case "audio":
    case "voice":
    case "document":
      return (
        <>
          <Media m={m} accountId={accountId} onOpenImage={onOpenImage} progress={progress} />
          <Text>{m.text}</Text>
        </>
      );
    case "location":
      return (
        <a
          href={`https://www.google.com/maps?q=${m.location?.lat},${m.location?.lng}`}
          target="_blank"
          rel="noreferrer"
          className="block rounded-lg bg-black/5 px-3 py-2 text-sm hover:bg-black/10"
        >
          📍 {m.location?.name || "Location"}
          <span className="block text-xs text-brand-700">Open in Google Maps</span>
        </a>
      );
    case "contact":
      return (
        <div className="rounded-lg bg-black/5 px-3 py-2 text-sm">
          👤 <span className="font-semibold">{m.contact?.name || "Contact"}</span>
          {m.contact?.phone && <span className="block text-xs text-zinc-500">+{m.contact.phone}</span>}
          {m.text && <span className="block text-xs text-zinc-500">{m.text}</span>}
        </div>
      );
    case "poll":
      return <Text>{`📊 Poll: ${m.text}`}</Text>;
    default:
      return <p className="px-0.5 text-sm text-zinc-500 italic">This message type can only be seen on the phone</p>;
  }
}

// Media: shown when stored; otherwise a placeholder with the reason (or a "load" button for history media)
// progress: download % (or "saving") pushed by the backend while the media is fetched
function Media({ m, accountId, onOpenImage, progress }) {
  const media = m.media ?? {};
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      await api(`/inbox/${accountId}/messages/${m.id}/media`, { method: "POST" });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  if (media.status === "ready" && media.url) {
    if (m.type === "image") {
      return (
        <button type="button" onClick={() => onOpenImage(media.url)} className="mt-0.5 block overflow-hidden rounded-xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imagePreviewUrl(media.url)} alt="Photo" className="max-h-80 w-full object-cover" loading="lazy" />
        </button>
      );
    }
    if (m.type === "sticker") {
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={media.url} alt="Sticker" className="h-32 w-32 object-contain" loading="lazy" />;
    }
    if (m.type === "video" || m.type === "gif") {
      const gif = m.type === "gif";
      return <video src={media.url} controls={!gif} autoPlay={gif} loop={gif} muted={gif} playsInline className="mt-0.5 max-h-80 w-full rounded-xl bg-black" />;
    }
    if (m.type === "audio" || m.type === "voice") {
      return <audio src={media.url} controls className="mt-1 w-64 max-w-full" />;
    }
    return (
      <a href={downloadUrl(media.url)} className="mt-0.5 flex items-center gap-3 rounded-lg bg-black/5 px-3 py-2.5 hover:bg-black/10">
        <span className="text-2xl">📄</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{media.fileName || "Document"}</span>
          <span className="text-xs text-zinc-500">{[formatSize(media.size), "Download"].filter(Boolean).join(" · ")}</span>
        </span>
      </a>
    );
  }

  const label = {
    image: "📷 Photo",
    sticker: "Sticker",
    video: "🎥 Video",
    gif: "GIF",
    audio: "🎵 Audio",
    voice: "🎤 Voice message",
    document: `📄 ${media.fileName || "Document"}`,
  }[m.type];
  const details = [formatSize(media.size), formatDuration(media.seconds)].filter(Boolean).join(" · ");
  const note = {
    downloading: "Loading…",
    too_large: "Too large to load here. Open it on the phone.",
    failed: "Couldn't load it.",
    unavailable: "Media storage isn't set up on the server.",
  }[media.status];
  const busy = loading || media.status === "downloading";
  // "unavailable" too: media storage may have been set up since
  const canLoad = !busy && ["pending", "failed", "unavailable"].includes(media.status);

  return (
    <div className="relative mt-0.5 overflow-hidden rounded-xl bg-black/5">
      {media.thumbnail && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={media.thumbnail} alt="" aria-hidden className="h-40 w-64 max-w-full scale-110 object-cover opacity-60 blur-sm" />
      )}
      <div className={`${media.thumbnail ? "absolute inset-0" : ""} flex min-w-56 flex-col items-center justify-center gap-1 px-4 py-4 text-center`}>
        <span className="text-sm font-semibold">{label}</span>
        {details && <span className="text-xs text-zinc-600">{details}</span>}
        {(busy || note) && <span className="text-xs text-zinc-600">{busy ? busyText(m, progress) : note}</span>}
        {busy && typeof progress === "number" && (
          <span className="mt-1 h-1 w-32 overflow-hidden rounded-full bg-black/10">
            <span className="block h-full rounded-full bg-brand-600 transition-all" style={{ width: progress + "%" }} />
          </span>
        )}
        {canLoad && (
          <button type="button" onClick={load} className="mt-1 rounded-full bg-brand-700 px-3 py-1 text-xs font-semibold text-snow hover:bg-brand-800">
            {media.status === "failed" ? "Try again" : "Tap to load"}
          </button>
        )}
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
    </div>
  );
}

function Ticks({ status }) {
  if (status === "pending") return <span title="Sending">🕓</span>;
  if (status === "failed") return <span className="font-bold text-red-600" title="Failed">!</span>;
  const double = status === "delivered" || status === "read";
  return (
    <span className={status === "read" ? "text-sky-500" : "text-zinc-400"} title={status}>
      <svg width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M1 6l3 3 6-7" />
        {double && <path d="M7 8.5l.5.5 6-7" />}
      </svg>
    </span>
  );
}

// What a media placeholder says while it's busy
function busyText(m, progress) {
  if (m.fromMe && m.status === "pending") return "Sending…";
  if (progress === "saving") return "Saving…";
  if (typeof progress === "number") return "Loading " + progress + "%";
  return "Loading…";
}
