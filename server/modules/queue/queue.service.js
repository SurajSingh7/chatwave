import QueueItem, { DONE_STATUSES } from "./queueItem.model.js";
import Chat from "../inbox/chat.model.js";
import { sendQueuedItem, startChat } from "../inbox/send.service.js";
import { listConnections } from "../whatsapp/whatsapp.service.js";
import { deleteAsset } from "../../services/storage.service.js";
import { emitTo, queueRoom } from "../../realtime/io.js";
import { HttpError } from "../../utils/httpError.js";
import { noteQueueProblem } from "../alerts/alerts.service.js";

// The send queue. Every second, each connected and not paused number may send one item, at most
// once per its gap. Order: missed ("send first") → ⚡ Priority → 📋 Up next → missed ("send after
// the queue"); inside a queue by the dragged order. An item whose time hasn't come is skipped, so
// later ones can pass it. ⏸ On hold never sends.

const TICK_MS = 250; // short, so a gap of N seconds really is N seconds (not rounded up to the next tick)
const MISSED_CHECK_MS = 15 * 1000;
const CLEANUP_MS = 60 * 60 * 1000;
const DASHBOARD_KEEP_MS = 7 * 24 * 60 * 60 * 1000; // dashboard items leave the Sent tab after 7 days

const lastSentAt = new Map(); // accountId -> ms
const busy = new Set(); // accountIds sending right now
const lastMissedCheck = new Map();

// Tells the queue pages of a number to reload (order and ETAs move together, so the whole list)
export function announce(accountId) {
  emitTo(queueRoom(accountId), "queue:changed", { accountId: String(accountId) });
}

const MS = (min) => min * 60 * 1000;
const dueOf = (item) => item.sendAt ?? item.createdAt; // when it should have gone (for "missed")
const readyAt = (item) => Math.max(item.sendAt?.getTime() ?? 0, item.nextAttemptAt?.getTime() ?? 0);

// Waiting items of a number in send order (not: hold, missed with "ask me")
async function waitingInOrder(conn) {
  const mode = conn.settings.queue.missedMode;
  const items = await QueueItem.find({ accountId: conn.id, status: { $in: ["queued", "missed"] }, queue: { $ne: "hold" } }).sort({
    order: 1,
    createdAt: 1,
  });
  const missed = items.filter((i) => i.status === "missed").sort((a, b) => dueOf(a) - dueOf(b));
  const queued = items.filter((i) => i.status === "queued");
  const priority = queued.filter((i) => i.queue === "priority");
  const next = queued.filter((i) => i.queue === "next");
  if (mode === "first") return [...missed, ...priority, ...next];
  if (mode === "after") return [...priority, ...next, ...missed];
  return [...priority, ...next];
}

// Items later than the number's limit become "missed" (once). Retrying items are not missed.
async function markMissed(conn, now) {
  const limit = now - MS(conn.settings.queue.missedAfterMinutes);
  const late = await QueueItem.find({ accountId: conn.id, status: "queued", queue: { $ne: "hold" }, attempts: 0 });
  let changed = false;
  for (const item of late) {
    if (dueOf(item).getTime() >= limit) continue;
    item.status = "missed";
    item.wasMissed = true;
    item.log("missed", `More than ${conn.settings.queue.missedAfterMinutes} min late`);
    await item.save();
    noteQueueProblem(conn, "missed", item);
    changed = true;
  }
  if (changed) announce(conn.id);
}

async function processItem(conn, item) {
  item.status = "sending";
  item.attempts += 1;
  item.log("sending", `Attempt ${item.attempts}`);
  await item.save();
  announce(conn.id);

  let result;
  let permanent = false;
  try {
    let chat = item.to.chat ? await Chat.findOne({ _id: item.to.chat, accountId: conn.id }) : null;
    if (!chat && item.to.phone) {
      chat = await startChat(conn, item.to.phone); // checks the number is on WhatsApp
      item.to.chat = chat._id;
      item.to.name ??= chat.name;
    }
    if (!chat) throw Object.assign(new Error("The chat no longer exists"), { status: 404 });
    result = await sendQueuedItem(conn, chat, item);
  } catch (err) {
    // Not on WhatsApp / no chat: retrying won't help
    permanent = err.status === 404 || err.status === 400;
    result = { ok: false, error: err.message };
  }
  lastSentAt.set(conn.id, Date.now());

  if (result.ok) {
    item.status = "sent";
    item.sentAt = new Date();
    item.waId = result.message.waId;
    item.message = result.message._id;
    item.lastError = null;
    item.nextAttemptAt = null;
    item.log("sent");
  } else {
    const waits = conn.settings.queue.retryMinutes;
    item.lastError = result.error;
    if (!permanent && item.attempts <= waits.length) {
      const wait = waits[item.attempts - 1];
      item.status = "queued";
      item.nextAttemptAt = new Date(Date.now() + MS(wait));
      item.log("retry", `${result.error} — next try in ${wait} min`);
    } else {
      item.status = "failed";
      item.log("failed", result.error);
      noteQueueProblem(conn, "failed", item);
    }
  }
  await item.save();
  announce(conn.id);
}

async function tickNumber(conn, now) {
  if ((lastMissedCheck.get(conn.id) ?? 0) + MISSED_CHECK_MS <= now) {
    lastMissedCheck.set(conn.id, now);
    await markMissed(conn, now);
  }
  if (conn.state.status !== "connected" || conn.settings.queue.paused) return;
  if ((lastSentAt.get(conn.id) ?? 0) + conn.settings.queue.gapSeconds * 1000 > now) return;

  const item = (await waitingInOrder(conn)).find((i) => readyAt(i) <= now);
  if (item) await processItem(conn, item);
}

function tick() {
  const now = Date.now();
  for (const conn of listConnections()) {
    if (busy.has(conn.id)) continue;
    busy.add(conn.id);
    tickNumber(conn, now)
      .catch((err) => conn.logger.error(`Queue: ${err.message}`))
      .finally(() => busy.delete(conn.id));
  }
}

// Dashboard items done (or given up) for 7 days leave the queue. API items are kept forever.
async function cleanup() {
  const before = new Date(Date.now() - DASHBOARD_KEEP_MS);
  const old = await QueueItem.find({ source: "dashboard", status: { $in: [...DONE_STATUSES, "failed", "cancelled"] }, updatedAt: { $lt: before } });
  for (const item of old) {
    // A sent item's file now belongs to the chat message; only never-sent files are deleted (exact id)
    if (!DONE_STATUSES.includes(item.status) && item.content.media?.publicId) {
      await deleteAsset(item.content.media.publicId, item.content.media.resourceType).catch(() => {});
    }
    await item.deleteOne();
  }
}

export async function startQueue() {
  // Items that were "sending" when the server stopped may or may not have gone out: don't resend
  // them by themselves (no duplicates); they show up as failed with a note and can be retried.
  const stuck = await QueueItem.find({ status: "sending" });
  for (const item of stuck) {
    item.status = "failed";
    item.lastError = "The server restarted while this was being sent. Check the chat, then retry if needed.";
    item.log("failed", item.lastError);
    await item.save();
  }
  setInterval(tick, TICK_MS);
  setInterval(() => cleanup().catch((err) => console.error(`Queue cleanup: ${err.message}`)), CLEANUP_MS);
  cleanup().catch(() => {});
}

// ---- ETAs for the queue page ----

// Simulates the worker: when will each waiting item go? (null while paused / not connected)
export async function estimate(conn) {
  const items = await waitingInOrder(conn);
  const etas = new Map();
  if (conn.state.status !== "connected" || conn.settings.queue.paused) return etas;
  const gap = conn.settings.queue.gapSeconds * 1000;
  let t = Math.max(Date.now(), (lastSentAt.get(conn.id) ?? 0) + gap);
  const pending = items.slice(0, 500);
  while (pending.length) {
    let i = pending.findIndex((item) => readyAt(item) <= t);
    if (i === -1) {
      t = Math.min(...pending.map(readyAt));
      i = pending.findIndex((item) => readyAt(item) <= t);
    }
    const [item] = pending.splice(i, 1);
    etas.set(item.id, new Date(t));
    t += gap;
  }
  return etas;
}

// ---- ordering ----

export async function nextOrder(accountId, queue, { first = false } = {}) {
  const edge = await QueueItem.findOne({ accountId, queue, status: { $in: ["queued", "missed", "sending"] } })
    .sort({ order: first ? 1 : -1 })
    .lean();
  if (!edge) return 0;
  return first ? edge.order - 1 : edge.order + 1;
}

// Saves the order of a queue as dragged in the browser (ids = the whole tab, top to bottom)
export async function reorder(accountId, queue, ids) {
  const items = await QueueItem.find({ _id: { $in: ids }, accountId, queue });
  if (items.length !== ids.length) throw new HttpError(400, "The list changed meanwhile, reload and try again");
  await QueueItem.bulkWrite(ids.map((id, index) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: index } } } })));
  announce(accountId);
}

// ▲ / ▼: swap with the neighbour in the same queue
export async function moveStep(item, direction) {
  const neighbour = await QueueItem.findOne({
    accountId: item.accountId,
    queue: item.queue,
    status: { $in: ["queued", "missed"] },
    order: direction === "up" ? { $lt: item.order } : { $gt: item.order },
  }).sort({ order: direction === "up" ? -1 : 1 });
  if (!neighbour) return;
  [item.order, neighbour.order] = [neighbour.order, item.order];
  if (item.order === neighbour.order) item.order += direction === "up" ? -1 : 1;
  await Promise.all([item.save(), neighbour.save()]);
  announce(item.accountId);
}
