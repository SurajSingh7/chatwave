import { sendMail, isMailConfigured } from "./mailer.js";
import { alertRecipients, getSettings } from "../settings/settings.service.js";
import { listConnections } from "../whatsapp/whatsapp.service.js";
import { env } from "../../config/env.js";

// Email alerts (one per problem + one when it's fixed, no repeats):
//   - a number disconnected for 5+ min       → "recovered" when it's connected again
//   - a number logged out (needs a new QR)   → "linked again"
//   - queue messages failed / missed         → collected: at most one email per number and kind per 15 min
// A server that is fully down can't send email: cron-job.org / UptimeRobot cover that (Phase 8).

const CHECK_MS = 15 * 1000;
const DOWN_AFTER_MS = 5 * 60 * 1000;
const DIGEST_EVERY_MS = 15 * 60 * 1000;

const watch = new Map(); // accountId -> { downSince, alerted: null | "disconnected" | "logged_out" }
const problems = new Map(); // `${accountId}:${kind}` -> { accountId, label, kind, items: [], lastSent }

const link = (path) => `${env.appUrl}${path}`;

async function mail(message) {
  if (!isMailConfigured) {
    console.warn(`Alert not emailed (email isn't set up): ${message.subject}`);
    return;
  }
  try {
    await sendMail({ to: alertRecipients(), ...message });
  } catch (err) {
    console.error(`Alert email failed: ${err.message}`);
  }
}

// ---- connection watch ----

function checkConnections() {
  const settings = getSettings().alerts;
  const now = Date.now();
  for (const conn of listConnections()) {
    const w = watch.get(conn.id) ?? { downSince: null, alerted: null };
    watch.set(conn.id, w);
    const { status } = conn.state;
    const number = conn.state.account?.number ? `+${conn.state.account.number}` : "";
    const page = link(`/n/${conn.id}/number`);

    if (status === "connected") {
      if (w.alerted === "disconnected" && settings.disconnected) {
        mail({ subject: `${conn.label} reconnected`, title: `✅ ${conn.label} is connected again`, lines: [`WhatsApp ${number} works again. The queue continues by itself.`] });
      }
      if (w.alerted === "logged_out" && settings.loggedOut) {
        mail({ subject: `${conn.label} linked again`, title: `✅ ${conn.label} is linked again`, lines: [`WhatsApp ${number} was linked again and works.`] });
      }
      w.downSince = null;
      w.alerted = null;
      continue;
    }

    if (status === "logged_out") {
      if (w.alerted !== "logged_out" && settings.loggedOut) {
        mail({
          subject: `${conn.label} was logged out`,
          title: `⚠ ${conn.label} was logged out of WhatsApp`,
          lines: ["Nothing is sent or received on this number until it's linked again with a new QR code.", conn.state.lastError ?? ""],
          button: { label: "Link it again", url: page },
        });
      }
      w.alerted = "logged_out";
      continue;
    }

    // connecting / disconnected (qr_needed = never linked or cancelled: no alert)
    if (status === "connecting" || status === "disconnected") {
      w.downSince ??= now;
      if (!w.alerted && now - w.downSince >= DOWN_AFTER_MS) {
        w.alerted = "disconnected";
        if (settings.disconnected) {
          mail({
            subject: `${conn.label} is disconnected`,
            title: `⚠ ${conn.label} has been disconnected for 5+ minutes`,
            lines: [`WhatsApp ${number} can't send or receive right now. ChatWave keeps trying to reconnect.`, conn.state.lastError ?? ""],
            button: { label: "Open the number", url: page },
          });
        }
      }
    }
  }
}

// ---- failed / missed messages (called by the queue) ----

export function noteQueueProblem(conn, kind, item) {
  const key = `${conn.id}:${kind}`;
  const entry = problems.get(key) ?? { accountId: conn.id, label: conn.label, kind, items: [], lastSent: 0 };
  entry.label = conn.label;
  entry.items.push({
    to: item.to?.name || (item.to?.phone ? `+${item.to.phone}` : "a chat"),
    text: (item.content?.text || item.content?.type || "").slice(0, 80),
    error: item.lastError,
    source: item.source,
  });
  problems.set(key, entry);
}

function flushProblems() {
  const settings = getSettings().alerts;
  const now = Date.now();
  for (const entry of problems.values()) {
    if (!entry.items.length || now - entry.lastSent < DIGEST_EVERY_MS) continue;
    const items = entry.items.splice(0);
    entry.lastSent = now;
    if (!settings[entry.kind]) continue;
    const failed = entry.kind === "failed";
    const shown = items.slice(0, 20);
    mail({
      subject: `${entry.label}: ${items.length} message${items.length === 1 ? "" : "s"} ${failed ? "failed" : "missed"}`,
      title: `${failed ? "✕" : "⚠"} ${items.length} message${items.length === 1 ? "" : "s"} ${failed ? "failed after all retries" : "missed their time"} on ${entry.label}`,
      lines: [
        ...shown.map((i) => `• To ${i.to}${i.source === "api" ? " (API)" : ""}: "${i.text}"${failed && i.error ? ` — ${i.error}` : ""}`),
        ...(items.length > shown.length ? [`…and ${items.length - shown.length} more.`] : []),
      ],
      button: { label: `Open the ${failed ? "Failed" : "Missed"} tab`, url: link(`/n/${entry.accountId}/queue`) },
    });
  }
}

export function startAlerts() {
  setInterval(() => {
    try {
      checkConnections();
      flushProblems();
    } catch (err) {
      console.error(`Alerts: ${err.message}`);
    }
  }, CHECK_MS);
}

export async function sendTestEmail(user) {
  if (!isMailConfigured) throw Object.assign(new Error("Email isn't set up: add SMTP_USER and SMTP_PASS to the backend .env"), { status: 400 });
  await sendMail({
    to: alertRecipients(),
    subject: "Test email",
    title: "✅ ChatWave alert emails work",
    lines: [`Sent by ${user.name} from the Settings page. Alerts go to: ${alertRecipients().join(", ")}.`],
  });
}
