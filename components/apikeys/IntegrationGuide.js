"use client";

import { useState } from "react";
import { siteUrl } from "@/lib/backend";
import Sheet from "@/components/Sheet";

const LANGS = [
  ["curl", "curl"],
  ["node", "Node.js"],
  ["python", "Python"],
  ["php", "PHP"],
];

const fence = (lang, code) => `\`\`\`${lang}\n${code}\n\`\`\``;

function sendExample(lang, url) {
  if (lang === "curl") {
    return fence(
      "bash",
      `curl -X POST "$CHATWAVE_API_URL/messages" \\
  -H "Authorization: Bearer $CHATWAVE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"to":"919876543210","text":"Your order is on its way"}'`
    );
  }
  if (lang === "node") {
    return fence(
      "js",
      `// Node.js 18+ (built-in fetch). Server side only: never put the key in a web page.
async function sendWhatsApp(to, text, options = {}) {
  const res = await fetch(\`\${process.env.CHATWAVE_API_URL}/messages\`, {
    method: "POST",
    headers: {
      Authorization: \`Bearer \${process.env.CHATWAVE_API_KEY}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ to, text, ...options }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(\`ChatWave \${res.status} \${data.error?.code}: \${data.error?.message}\`);
  return data; // { id, status: "queued", ... }
}

await sendWhatsApp("919876543210", "Your order is on its way");`
    );
  }
  if (lang === "python") {
    return fence(
      "python",
      `# pip install requests
import os, requests

def send_whatsapp(to, text, **options):
    res = requests.post(
        f"{os.environ['CHATWAVE_API_URL']}/messages",
        headers={"Authorization": f"Bearer {os.environ['CHATWAVE_API_KEY']}"},
        json={"to": to, "text": text, **options},
        timeout=30,
    )
    data = res.json()
    if not res.ok:
        raise Exception(f"ChatWave {res.status_code} {data['error']['code']}: {data['error']['message']}")
    return data  # {"id": ..., "status": "queued", ...}

send_whatsapp("919876543210", "Your order is on its way")`
    );
  }
  return fence(
    "php",
    `<?php
function sendWhatsApp(string $to, string $text, array $options = []): array {
    $ch = curl_init(getenv('CHATWAVE_API_URL') . '/messages');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . getenv('CHATWAVE_API_KEY'),
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode(array_merge(['to' => $to, 'text' => $text], $options)),
    ]);
    $data = json_decode(curl_exec($ch), true);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($status >= 300) throw new Exception("ChatWave $status {$data['error']['code']}: {$data['error']['message']}");
    return $data; // ['id' => ..., 'status' => 'queued', ...]
}

sendWhatsApp('919876543210', 'Your order is on its way');`
  );
}

// The whole guide as Markdown, filled with this key's numbers, permissions and limits
export function buildGuide({ apiKey, options, secret, langs }) {
  const base = `${siteUrl()}/v1`;
  const numbers = options.numbers.filter((n) => apiKey.accounts.includes(n.id));
  const def = numbers.find((n) => n.id === apiKey.defaultAccount) ?? numbers[0];
  const groups = options.groups.filter((g) => apiKey.groups?.includes(g.id));
  const s = apiKey.scopes ?? {};
  const yes = (v) => (v ? "yes" : "no");

  const rules = [
    `- Sends from: ${numbers.map((n) => `${n.label} (${n.number ? `+${n.number}` : "not linked yet"})${n.id === def?.id ? " — default" : ""}`).join(", ")}`,
    `- Send to phone numbers: ${s.individuals ? (apiKey.individualsMode === "allowlist" ? `only ${apiKey.individuals.join(", ")}` : "yes, any number") : "no"}`,
    `- Send to groups: ${s.groups ? (groups.length ? "yes, the groups listed below" : "yes, but no group is allowed yet") : "no"}`,
    `- Send photos / videos / documents: ${yes(s.media)}`,
    `- Use priority: ${yes(s.priority)}`,
    `- Limits: ${apiKey.rateLimit?.perMinute ?? 60} requests per minute, ${apiKey.rateLimit?.perDay ?? 5000} messages per 24 hours`,
    apiKey.ipWhitelist?.length ? `- Only works from these server IPs: ${apiKey.ipWhitelist.join(", ")}` : null,
    apiKey.expiresAt ? `- The key expires on ${new Date(apiKey.expiresAt).toLocaleDateString("en-IN", { dateStyle: "long" })}` : null,
  ].filter(Boolean);

  return `# ChatWave WhatsApp API — Integration guide

ChatWave sends WhatsApp messages for your app. Your server calls one HTTP endpoint with a phone number and a
text; ChatWave queues the message and WhatsApp delivers it. You can then check if it was sent, delivered and read.

## 1. Setup

Add these two values to your server's environment (\`.env\`):

\`\`\`env
CHATWAVE_API_URL=${base}
CHATWAVE_API_KEY=${secret || "<paste the API key here>"}
\`\`\`

- Keep the key secret: use it only on your server, never in a web page, mobile app or public repo.
- Every request sends it as a header: \`Authorization: Bearer <key>\`.
- Phone numbers are digits with the country code, no "+" or spaces: \`919876543210\`.

## 2. Send a message (minimum)

\`POST $CHATWAVE_API_URL/messages\` with \`to\` and \`text\`:

${langs.map((l) => sendExample(l, base)).join("\n\n")}

Answer (201):

\`\`\`json
{ "id": "6ac68dc9d1b6f836f6fbe505", "status": "queued", "from": "${def?.number ?? "919xxxxxxxxx"}", "to": { "phone": "919876543210" }, "type": "text", "text": "Your order is on its way" }
\`\`\`

Save the \`id\` if you want to check the status later.

## 3. All fields of POST /messages

| Field | Needed? | What it is / when to use it |
|---|---|---|
| \`to\` | **Required** | Who gets it: a phone number with country code, or a group id from \`GET /groups\`. |
| \`text\` | **Required*** | The message. *With media it's the caption and may be left out. |
| \`from\` | Optional | Which WhatsApp number sends it. Leave it out to use the default number${def?.number ? ` (+${def.number})` : ""}. Only needed when this key may use 2+ numbers. |
| \`mediaUrl\` | Optional | Public link to a photo, video, audio or document to send. |
| \`type\` | Optional | image / video / audio / document. Usually not needed: it's worked out from the file. |
| \`sendAt\` | Optional | Send later: date-time with time zone, e.g. \`2026-10-08T10:00:00+05:30\`. Left out = now. |
| \`priority\` | Optional | \`true\` = goes before the normal queue (only if this key allows priority). |
| \`idempotencyKey\` | Optional | Your own unique id (e.g. order number). If the same request is sent twice, only one message goes out. Recommended for automatic retries. |

To upload a file instead of \`mediaUrl\`, send \`multipart/form-data\` with the same fields plus \`file\`:

\`\`\`bash
curl -X POST "$CHATWAVE_API_URL/messages" -H "Authorization: Bearer $CHATWAVE_API_KEY" \\
  -F to=919876543210 -F text="Invoice attached" -F file=@invoice.pdf
\`\`\`

## 4. Check a message

\`GET $CHATWAVE_API_URL/messages/{id}\` returns its \`status\`:

- \`queued\` → waiting in the queue · \`sending\` → being sent · \`sent\` → reached WhatsApp
- \`delivered\` → on the person's phone · \`read\` → opened
- \`failed\` (see \`error\`) · \`missed\` (its time passed) · \`cancelled\`

Cancel a message that hasn't been sent yet: \`DELETE $CHATWAVE_API_URL/messages/{id}\`.
Your numbers: \`GET $CHATWAVE_API_URL/numbers\` · groups you may send to: \`GET $CHATWAVE_API_URL/groups\`.

## 5. What this key may do

${rules.join("\n")}
${groups.length ? `\nGroups (use the id as \`to\`):\n\n${groups.map((g) => `- ${g.name}: \`${g.id}\``).join("\n")}\n` : ""}
## 6. Errors

Errors look like \`{ "error": { "code": "...", "message": "..." } }\` with an HTTP status:

| Status / code | Meaning | What to do |
|---|---|---|
| 401 \`missing_key\` \`invalid_key\` \`revoked_key\` \`expired_key\` | Key problem | Check the key; ask for a new one |
| 403 \`*_not_allowed\`, \`scope_*\`, \`ip_not_allowed\` | Not allowed for this key | Don't retry; ask the ChatWave admin |
| 403 \`ip_blocked\` | Too many wrong keys from your IP | Wait 1 hour |
| 422 \`invalid_to\` \`empty_message\` \`invalid_send_at\` \`invalid_media_url\` | The request is wrong | Fix it, don't retry as is |
| 413 \`file_too_large\` | File over the limit | Send a smaller file |
| 429 \`rate_limited\` / \`daily_limit\` | Too many requests | Retry a bit later / tomorrow |
| 5xx | ChatWave problem | Retry later, with the same \`idempotencyKey\` |

## 7. Note for AI assistants

Use this guide to write a small server-side helper \`sendWhatsApp(to, text, options)\` that reads
\`CHATWAVE_API_URL\` and \`CHATWAVE_API_KEY\` from the environment, posts to \`/messages\`, throws on non-2xx
answers using \`error.code\` / \`error.message\`, and passes an \`idempotencyKey\` when the caller retries.
`;
}

// Preview (editable), copy and download of the guide
export default function GuideSheet({ apiKey, options, secret, onClose }) {
  const [langs, setLangs] = useState(["curl", "node", "python"]);
  const [withKey, setWithKey] = useState(Boolean(secret));
  const [text, setText] = useState(() => buildGuide({ apiKey, options, secret: secret && withKey ? secret : null, langs: ["curl", "node", "python"] }));
  const [copied, setCopied] = useState(false);

  // Options rebuild the text (edits made in the box are replaced)
  function rebuild(next) {
    const merged = { langs, withKey, ...next };
    setLangs(merged.langs);
    setWithKey(merged.withKey);
    setText(buildGuide({ apiKey, options, secret: secret && merged.withKey ? secret : null, langs: merged.langs }));
    setCopied(false);
  }

  function download() {
    const blob = new Blob([text], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chatwave-api-guide-${apiKey.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Sheet
      title={`Integration guide · ${apiKey.name}`}
      onClose={onClose}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {copied && <span className="mr-auto text-sm text-brand-700">Copied. Paste it to the developer or an AI.</span>}
          <button type="button" onClick={download} className="btn-ghost ring-1 ring-zinc-200">
            ⬇ Download .md
          </button>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            }}
            className="btn-primary"
          >
            📋 Copy guide
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-zinc-500">Filled in for this key. Edit anything below before you copy it.</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {secret ? (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={withKey} onChange={(e) => rebuild({ withKey: e.target.checked })} className="h-4 w-4 accent-brand-700" />
              Include the API key
            </label>
          ) : (
            <span className="text-xs text-zinc-500">The key itself can only be added right after Create / Rotate.</span>
          )}
          <span className="flex flex-wrap items-center gap-3">
            Examples:
            {LANGS.map(([value, label]) => (
              <label key={value} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={langs.includes(value)}
                  onChange={(e) => {
                    const next = e.target.checked ? [...langs, value] : langs.filter((l) => l !== value);
                    if (next.length) rebuild({ langs: LANGS.map(([v]) => v).filter((v) => next.includes(v)) });
                  }}
                  className="h-4 w-4 accent-brand-700"
                />
                {label}
              </label>
            ))}
          </span>
        </div>
        {secret && withKey && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">This text contains the secret key: share it only with the client, privately.</p>
        )}
        <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} className="input h-[50dvh] resize-y font-mono text-xs leading-relaxed" />
      </div>
    </Sheet>
  );
}
