"use client";

import { useState } from "react";
import { siteUrl } from "@/lib/backend";

// How other apps call the API: endpoints with ready-to-copy examples
export default function ApiDocs({ defaultNumber }) {
  const base = `${siteUrl()}/v1`;
  const from = defaultNumber || "919876543210";

  return (
    <div className="space-y-6">
      <div className="card p-5 text-sm">
        <p className="font-semibold">How it works</p>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-zinc-600">
          <li>
            You create a key here (<b>Keys</b> tab → New key) and pick the WhatsApp number(s) it may use. The one marked{" "}
            <b>Default</b> sends when the request doesn&apos;t say otherwise.
          </li>
          <li>
            You give the other app (client) just two things: the URL <Code>{`${base}/messages`}</Code> and the key{" "}
            <Code>cw_live_…</Code>.
          </li>
          <li>
            The client sends <Code>to</Code> + <Code>text</Code>. ChatWave puts it in that number&apos;s queue and WhatsApp delivers it.
          </li>
          <li>
            The answer has an <Code>id</Code>; the client can check the status with <Code>GET /messages/:id</Code>.
          </li>
        </ol>
      </div>

      <div className="card p-5 text-sm">
        <p className="font-semibold">Basics</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-600">
          <li>
            Send the key in every request: <Code>Authorization: Bearer cw_live_…</Code>. Keep it secret (server side only, never in a
            web page).
          </li>
          <li>
            Phone numbers: digits with country code, no + or spaces (<Code>919876543210</Code>).
          </li>
          <li>Messages go through the number&apos;s send queue (gap between messages, retries, missed handling).</li>
          <li>
            Errors: <Code>{`{ "error": { "code": "…", "message": "…" } }`}</Code> with the HTTP status (list at the bottom).
          </li>
        </ul>
      </div>

      <Endpoint
        method="POST"
        path="/messages"
        text="Send a message. Answer: 201 with the message and its id (or 200 with the first message when the same idempotencyKey was used before)."
        fields={[
          ["to", "required", "Who gets it: a phone number with country code (919876543210), or a group id from GET /groups."],
          ["text", "required*", "The message. *With a photo / file it's the caption and may be left out."],
          ["from", "optional", `Which of your WhatsApp numbers sends it (e.g. ${from}). Leave it out to use the key's Default number; only needed when one key may use 2+ numbers.`],
          ["mediaUrl", "optional", "To send a photo, video, audio or document: a public link to the file. (Or upload it as 'file' with multipart, see the file example.)"],
          ["type", "optional", "image | video | audio | document. Usually not needed: it's worked out from the file."],
          ["sendAt", "optional", "Send later instead of now: date-time with time zone, e.g. 2026-10-08T10:00:00+05:30. Left out = as soon as possible."],
          ["priority", "optional", "true = goes before the normal queue (⚡ Priority). Only if the key has the priority permission."],
          ["idempotencyKey", "optional", "Your own unique id for this message (e.g. the order number). If the same request is sent twice by mistake, only one message goes out."],
        ]}
        examples={{
          "Simplest (curl)": `curl -X POST ${base}/messages \\
  -H "Authorization: Bearer $CHATWAVE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"to":"919876543210","text":"Your order is on its way"}'`,
          "Simplest (JavaScript)": `const res = await fetch("${base}/messages", {
  method: "POST",
  headers: { Authorization: \`Bearer \${process.env.CHATWAVE_KEY}\`, "Content-Type": "application/json" },
  body: JSON.stringify({ to: "919876543210", text: "Your order is on its way" }),
});
const message = await res.json(); // { id: "…", status: "queued", ... }`,
          "With options": `// Every field except "to" and "text" is optional
body: JSON.stringify({
  to: "919876543210",
  text: "Reminder: your appointment is tomorrow",
  from: "${from}",                       // send from this number instead of the Default one
  sendAt: "2026-10-08T10:00:00+05:30",   // send at this time, not now
  idempotencyKey: "appointment-5521",    // never send this one twice
})`,
          "Photo by link": `curl -X POST ${base}/messages \\
  -H "Authorization: Bearer $CHATWAVE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"to":"919876543210","mediaUrl":"https://example.com/offer.jpg","text":"New offer!"}'`,
          "File upload": `curl -X POST ${base}/messages \\
  -H "Authorization: Bearer $CHATWAVE_KEY" \\
  -F to=919876543210 -F text="Invoice attached" -F file=@invoice.pdf`,
        }}
      />

      <Endpoint
        method="GET"
        path="/messages/:id"
        text="Status of a message this key created: queued → sending → sent → delivered → read, or failed / missed / cancelled. Poll it (webhooks come later)."
        examples={{ curl: `curl ${base}/messages/MESSAGE_ID -H "Authorization: Bearer $CHATWAVE_KEY"` }}
      />
      <Endpoint
        method="DELETE"
        path="/messages/:id"
        text="Cancel a message that hasn't been sent yet (409 when it's too late)."
        examples={{ curl: `curl -X DELETE ${base}/messages/MESSAGE_ID -H "Authorization: Bearer $CHATWAVE_KEY"` }}
      />
      <Endpoint
        method="GET"
        path="/groups"
        text="Groups this key may send to (optionally ?from=<your number>). Use their id as 'to'."
        examples={{ curl: `curl ${base}/groups -H "Authorization: Bearer $CHATWAVE_KEY"` }}
      />
      <Endpoint
        method="GET"
        path="/numbers"
        text="Your WhatsApp numbers this key may send from, whether they're connected, and which one is the default."
        examples={{ curl: `curl ${base}/numbers -H "Authorization: Bearer $CHATWAVE_KEY"` }}
      />

      <div className="card p-5 text-sm">
        <p className="font-semibold">Error codes</p>
        <div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {[
            ["401 missing_key / invalid_key / revoked_key / expired_key", "Key problem"],
            ["403 ip_blocked", "Too many wrong keys from this IP (1 hour)"],
            ["403 ip_not_allowed / number_not_allowed / group_not_allowed", "Not allowed for this key"],
            ["403 scope_groups / scope_individuals / scope_media / scope_priority", "Permission missing on the key"],
            ["422 invalid_to / empty_message / invalid_send_at / invalid_media_url", "Fix the request"],
            ["413 file_too_large", "File over the media limit"],
            ["429 rate_limited / daily_limit", "Slow down / try tomorrow"],
            ["404 not_found · 409 not_cancellable", "Unknown message / already sent"],
          ].map(([code, meaning]) => (
            <p key={code}>
              <Code>{code}</Code> <span className="text-zinc-500">{meaning}</span>
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

function Code({ children }) {
  return <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs break-all">{children}</code>;
}

function Endpoint({ method, path, text, fields, examples }) {
  const tabs = Object.keys(examples);
  const [tab, setTab] = useState(tabs[0]);
  const [copied, setCopied] = useState(false);
  const color = { GET: "bg-sky-50 text-sky-700", POST: "bg-brand-100 text-brand-800", DELETE: "bg-red-50 text-red-600" }[method];

  return (
    <div className="card p-5">
      <p className="flex items-center gap-2 font-mono text-sm font-semibold">
        <span className={`badge ${color}`}>{method}</span> /v1{path}
      </p>
      <p className="mt-2 text-sm text-zinc-600">{text}</p>
      {fields && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500 uppercase">
              <tr>
                <th className="py-1.5 pr-3 font-semibold">Field</th>
                <th className="py-1.5 pr-3 font-semibold">Needed?</th>
                <th className="py-1.5 font-semibold">What it is / when to use it</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {fields.map(([name, need, desc]) => (
                <tr key={name} className="align-top">
                  <td className="py-2 pr-3 font-mono text-xs font-semibold whitespace-nowrap">{name}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span className={`badge ${need.startsWith("required") ? "bg-red-50 text-red-600" : "bg-zinc-100 text-zinc-500"}`}>
                      {need.startsWith("required") ? `Required${need.endsWith("*") ? "*" : ""}` : "Optional"}
                    </span>
                  </td>
                  <td className="py-2 text-zinc-600">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-3 flex gap-1">
        {tabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${tab === t ? "bg-zinc-800 text-snow" : "text-zinc-500 hover:bg-zinc-100"}`}>
            {t}
          </button>
        ))}
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(examples[tab]);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="ml-auto text-xs font-semibold text-brand-700"
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
      <pre className="mt-2 overflow-x-auto rounded-xl bg-zinc-900 p-3 text-xs text-zinc-100">{examples[tab]}</pre>
    </div>
  );
}
