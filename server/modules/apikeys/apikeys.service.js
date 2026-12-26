import { createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import net from "node:net";
import ApiKey from "./apiKey.model.js";
import ApiLog from "./apiLog.model.js";
import QueueItem from "../queue/queueItem.model.js";

// ---- errors of the public API: { error: { code, message } } ----

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---- keys ----

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export const hashKey = (secret) => createHash("sha256").update(secret).digest("hex");

// New secret "cw_live_<40 random base62 chars>"; only its hash is stored
export function generateKey() {
  const bytes = randomBytes(40);
  const body = [...bytes].map((b) => ALPHABET[b % 62]).join("");
  const secret = `cw_live_${body}`;
  return { secret, hash: hashKey(secret), prefix: `${secret.slice(0, 12)}…` };
}

// ---- wrong keys: 10 within 15 minutes from one IP → that IP is blocked for 1 hour ----

const BAD_WINDOW_MS = 15 * 60 * 1000;
const BAD_LIMIT = 10;
const BLOCK_MS = 60 * 60 * 1000;
const badTries = new Map(); // ip -> timestamps
const blocked = new Map(); // ip -> until

function noteBadKey(ip) {
  const now = Date.now();
  const recent = (badTries.get(ip) ?? []).filter((t) => t > now - BAD_WINDOW_MS);
  recent.push(now);
  badTries.set(ip, recent);
  if (recent.length >= BAD_LIMIT) {
    blocked.set(ip, now + BLOCK_MS);
    badTries.delete(ip);
  }
}

// ---- per-key rate limits ----

const perMinute = new Map(); // keyId -> timestamps of the last minute

async function checkRateLimit(key) {
  const now = Date.now();
  const recent = (perMinute.get(key.id) ?? []).filter((t) => t > now - 60 * 1000);
  if (recent.length >= key.rateLimit.perMinute) {
    throw new ApiError(429, "rate_limited", `Too many requests: this key allows ${key.rateLimit.perMinute} per minute`);
  }
  recent.push(now);
  perMinute.set(key.id, recent);
}

// Messages created by this key in the last 24 h (counted from the queue, so restarts don't reset it)
export async function checkDailyLimit(key) {
  const count = await QueueItem.countDocuments({ apiKey: key._id, createdAt: { $gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } });
  if (count >= key.rateLimit.perDay) throw new ApiError(429, "daily_limit", `Daily limit reached: this key allows ${key.rateLimit.perDay} messages per 24 hours`);
}

// ---- middleware for /v1 ----

// "Authorization: Bearer cw_live_…" (or "X-API-Key: cw_live_…"). Logs every request.
export async function apiKeyAuth(req, res, next) {
  const started = Date.now();
  res.on("finish", () => {
    ApiLog.create({
      key: req.apiKey?._id ?? null,
      keyName: req.apiKey?.name,
      ip: req.ip,
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      code: res.locals.errorCode,
      item: res.locals.itemId ?? null,
      ms: Date.now() - started,
    }).catch(() => {});
  });

  const ip = req.ip;
  if ((blocked.get(ip) ?? 0) > Date.now()) throw new ApiError(403, "ip_blocked", "Too many wrong API keys from this IP. Try again later.");

  const secret = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? req.headers["x-api-key"];
  if (!secret) throw new ApiError(401, "missing_key", "Send the API key as 'Authorization: Bearer <key>'");

  const key = await ApiKey.findOne({ hash: hashKey(String(secret)) });
  if (!key) {
    noteBadKey(ip);
    throw new ApiError(401, "invalid_key", "Invalid API key");
  }
  if (key.revokedAt) throw new ApiError(401, "revoked_key", "This API key was revoked");
  if (key.expiresAt && key.expiresAt < new Date()) throw new ApiError(401, "expired_key", "This API key has expired");
  if (key.ipWhitelist.length && !key.ipWhitelist.includes(normalizeIp(ip))) {
    throw new ApiError(403, "ip_not_allowed", `This key can't be used from ${normalizeIp(ip)}`);
  }

  req.apiKey = key;
  await checkRateLimit(key);
  ApiKey.updateOne({ _id: key._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
  next();
}

// "::ffff:1.2.3.4" → "1.2.3.4"
export const normalizeIp = (ip = "") => ip.replace(/^::ffff:/, "");

export function apiErrorHandler(err, _req, res, _next) {
  let status = err.status ?? 500;
  let code = err.code ?? "server_error";
  let message = err.message;
  if (err.name === "MulterError") {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    code = err.code === "LIMIT_FILE_SIZE" ? "file_too_large" : "bad_upload";
  } else if (err.type === "entity.parse.failed") {
    status = 400;
    code = "bad_json";
    message = "The request body is not valid JSON";
  } else if (status >= 500) {
    console.error(err);
    message = "Something went wrong";
  } else if (!err.code) {
    code = status === 404 ? "not_found" : status === 413 ? "file_too_large" : "bad_request";
  }
  res.locals.errorCode = code;
  res.status(status).json({ error: { code, message } });
}

// ---- media from a URL (mediaUrl) ----

// Private / local addresses can't be fetched (no reaching into our own network through the API)
function isPrivate(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const lower = address.toLowerCase();
  return lower === "::1" || lower === "::" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80") || lower.startsWith("::ffff:");
}

// Downloads a public file, at most maxBytes, within 30 s. Returns { buffer, mimetype, fileName }.
export async function fetchMediaUrl(url, maxBytes) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new ApiError(422, "invalid_media_url", "mediaUrl is not a valid URL");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) throw new ApiError(422, "invalid_media_url", "mediaUrl must be http(s)");
  const addresses = await lookup(parsed.hostname, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((a) => isPrivate(a.address))) throw new ApiError(422, "invalid_media_url", "mediaUrl must point to a public server");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(parsed, { signal: controller.signal, redirect: "error" });
    if (!res.ok) throw new ApiError(422, "media_unreachable", `mediaUrl answered ${res.status}`);
    if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new ApiError(413, "file_too_large", "The file at mediaUrl is too big");
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > maxBytes) {
        controller.abort();
        throw new ApiError(413, "file_too_large", "The file at mediaUrl is too big");
      }
      chunks.push(chunk);
    }
    const fileName = decodeURIComponent(parsed.pathname.split("/").pop() || "file");
    return { buffer: Buffer.concat(chunks), mimetype: (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0], fileName };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(422, "media_unreachable", `Couldn't download mediaUrl: ${err.name === "AbortError" ? "timed out" : err.message}`);
  } finally {
    clearTimeout(timer);
  }
}
