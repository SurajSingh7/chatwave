import { Router } from "express";
import mongoose from "mongoose";
import net from "node:net";
import ApiKey from "./apiKey.model.js";
import ApiLog from "./apiLog.model.js";
import { generateKey } from "./apikeys.service.js";
import QueueItem from "../queue/queueItem.model.js";
import Chat from "../inbox/chat.model.js";
import WaAccount from "../whatsapp/account.model.js";
import { allowedAccountIds, coversAccounts } from "../whatsapp/access.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { HttpError } from "../../utils/httpError.js";

// Dashboard: manage the keys of the public API
const router = Router();
router.use(requireAuth, requirePermission("apikeys.manage"));

const LOG_PAGE = 50;
const ids = (list) => (list ?? []).map(String);

// A key whose numbers you can't all use is read-only for you
const canManage = (user, key) => coversAccounts(user, ids(key.accounts));

// Checks and normalises the settings of a key (create and edit)
async function cleanSettings(user, input, current) {
  const out = {};
  if (input.name !== undefined || !current) {
    out.name = String(input.name ?? "").trim();
    if (!out.name) throw new HttpError(400, "Give the key a name");
  }

  const accounts = input.accounts !== undefined ? [...new Set(ids(input.accounts))] : ids(current?.accounts);
  if (input.accounts !== undefined) {
    if (!accounts.length) throw new HttpError(400, "Pick at least one WhatsApp number");
    if (!accounts.every((id) => mongoose.isValidObjectId(id))) throw new HttpError(400, "Unknown WhatsApp number");
    if ((await WaAccount.countDocuments({ _id: { $in: accounts } })) !== accounts.length) throw new HttpError(400, "Unknown WhatsApp number");
    if (!coversAccounts(user, accounts)) throw new HttpError(403, "You can't give a key a number you can't use yourself");
    out.accounts = accounts;
  }
  if (input.defaultAccount !== undefined || input.accounts !== undefined) {
    const def = input.defaultAccount !== undefined ? input.defaultAccount : current?.defaultAccount;
    out.defaultAccount = def && accounts.includes(String(def)) ? String(def) : (accounts[0] ?? null);
  }

  if (input.scopes !== undefined) {
    out.scopes = {};
    for (const s of ["individuals", "groups", "media", "priority"]) out.scopes[s] = Boolean(input.scopes[s]);
  }

  if (input.groups !== undefined) {
    const groups = [...new Set(ids(input.groups))];
    if (!groups.every((id) => mongoose.isValidObjectId(id))) throw new HttpError(400, "Unknown group");
    const found = await Chat.countDocuments({ _id: { $in: groups }, type: "group", accountId: { $in: accounts } });
    if (found !== groups.length) throw new HttpError(400, "Pick groups of the key's numbers only");
    out.groups = groups;
  }

  if (input.individualsMode !== undefined) {
    if (!["any", "allowlist"].includes(input.individualsMode)) throw new HttpError(400, "Unknown individuals mode");
    out.individualsMode = input.individualsMode;
  }
  if (input.individuals !== undefined) {
    const list = [...new Set((input.individuals ?? []).map((n) => String(n).replace(/\D/g, "")).filter(Boolean))];
    const bad = list.find((n) => n.length < 11 || n.length > 15);
    if (bad) throw new HttpError(400, `${bad}: phone numbers need the country code (e.g. 919876543210)`);
    out.individuals = list;
  }

  if (input.rateLimit !== undefined) {
    const int = (v, max, what) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, `${what} must be a whole number from 1 to ${max}`);
      return n;
    };
    out.rateLimit = {
      perMinute: int(input.rateLimit.perMinute, 100000, "Requests per minute"),
      perDay: int(input.rateLimit.perDay, 10000000, "Messages per day"),
    };
  }

  if (input.ipWhitelist !== undefined) {
    const list = [...new Set((input.ipWhitelist ?? []).map((ip) => String(ip).trim()).filter(Boolean))];
    const bad = list.find((ip) => !net.isIP(ip));
    if (bad) throw new HttpError(400, `${bad} is not an IP address`);
    out.ipWhitelist = list;
  }

  if (input.expiresAt !== undefined) {
    out.expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (out.expiresAt && Number.isNaN(out.expiresAt.getTime())) throw new HttpError(400, "Invalid expiry date");
  }
  return out;
}

async function findKey(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, "API key not found");
  const key = await ApiKey.findById(req.params.id);
  if (!key) throw new HttpError(404, "API key not found");
  if (!canManage(req.user, key)) throw new HttpError(403, "This key uses a number you can't use, so you can't change it");
  return key;
}

// Keys + how much they were used
router.get("/", async (req, res) => {
  const keys = await ApiKey.find().sort({ createdAt: -1 });
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [day, total] = await Promise.all([
    QueueItem.aggregate([{ $match: { source: "api", createdAt: { $gt: since } } }, { $group: { _id: "$apiKey", n: { $sum: 1 } } }]),
    QueueItem.aggregate([{ $match: { source: "api" } }, { $group: { _id: "$apiKey", n: { $sum: 1 } } }]),
  ]);
  const count = (list, id) => list.find((x) => String(x._id) === id)?.n ?? 0;
  res.json({
    keys: keys.map((k) => ({ ...k.toJSON(), usage: { day: count(day, k.id), total: count(total, k.id) }, canManage: canManage(req.user, k) })),
  });
});

// For the key form: numbers you may hand out and their groups
router.get("/options", async (req, res) => {
  const allowed = allowedAccountIds(req.user);
  const accounts = await WaAccount.find(allowed === null ? {} : { _id: { $in: allowed } }).sort({ createdAt: 1 });
  const groups = await Chat.find({ type: "group", accountId: { $in: accounts.map((a) => a._id) } }).sort({ name: 1 });
  res.json({
    numbers: accounts.map((a) => ({ id: a.id, label: a.label, number: a.number })),
    groups: groups.map((g) => ({ id: g.id, accountId: String(g.accountId), name: g.name || "Unnamed group" })),
  });
});

// Create: the secret is in this answer only
router.post("/", async (req, res) => {
  const input = { scopes: { individuals: true, media: true }, ...(req.body ?? {}) };
  if (!input.accounts) throw new HttpError(400, "Pick at least one WhatsApp number");
  const settings = await cleanSettings(req.user, input, null);
  const { secret, hash, prefix } = generateKey();
  const key = await ApiKey.create({ ...settings, hash, prefix, createdBy: req.user.id, createdByName: req.user.name });
  res.status(201).json({ key, secret });
});

router.patch("/:id", async (req, res) => {
  const key = await findKey(req);
  Object.assign(key, await cleanSettings(req.user, req.body ?? {}, key));
  await key.save();
  res.json({ key });
});

// Revoke: stops working at once (kept for the history of its messages)
router.post("/:id/revoke", async (req, res) => {
  const key = await findKey(req);
  key.revokedAt ??= new Date();
  await key.save();
  res.json({ key });
});

// Rotate: same settings, new secret (shown once); the old secret stops working
router.post("/:id/rotate", async (req, res) => {
  const key = await findKey(req);
  if (key.revokedAt) throw new HttpError(400, "A revoked key can't be rotated");
  const { secret, hash, prefix } = generateKey();
  key.hash = hash;
  key.prefix = prefix;
  await key.save();
  res.json({ key, secret });
});

// Activity log (all keys or ?key=<id>), newest first; ?before=<at> for older
router.get("/logs", async (req, res) => {
  const query = {};
  if (req.query.key) {
    if (!mongoose.isValidObjectId(req.query.key)) throw new HttpError(400, "Unknown key");
    query.key = req.query.key;
  }
  if (req.query.before) query.at = { $lt: new Date(String(req.query.before)) };
  const logs = await ApiLog.find(query).sort({ at: -1 }).limit(LOG_PAGE);
  res.json({ logs, hasMore: logs.length === LOG_PAGE });
});

export default router;
