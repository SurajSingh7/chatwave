import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidDecode,
  makeCacheableSignalKeyStore,
  S_WHATSAPP_NET,
} from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";
import WaAccount from "./account.model.js";
import { loadMongoAuthState, hasSavedSession, clearSession, isLinked, removeLegacySessions } from "./authState.js";
import { emitTo, permRoom, accountRoom, ROOM_ALL } from "../../realtime/io.js";
import { HttpError } from "../../utils/httpError.js";
import { attachInbox, removeInboxData } from "../inbox/inbox.service.js";

// Baileys logs a lot; warnings and errors are enough (BAILEYS_LOG_LEVEL=debug to dig into problems)
const baseLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || "warn" });

const RECONNECT_MIN_MS = 2000;
const RECONNECT_MAX_MS = 60000;

// Per-number settings kept on the connection (and sent to the browser with the status)
function settingsOf(doc) {
  const q = doc.queue ?? {};
  return {
    sendReadReceipts: doc.sendReadReceipts !== false,
    queue: {
      paused: Boolean(q.paused),
      gapSeconds: q.gapSeconds ?? 5,
      retryMinutes: q.retryMinutes?.length ? [...q.retryMinutes] : [],
      missedAfterMinutes: q.missedAfterMinutes ?? 30,
      missedMode: q.missedMode ?? "first",
    },
  };
}

// Checks a partial queue-settings update → { "queue.x": value } for $set
function queueSettingsUpdate(input) {
  const set = {};
  const int = (v, min, max, what) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${what} must be a whole number from ${min} to ${max}`);
    return n;
  };
  if (input.paused !== undefined) set["queue.paused"] = Boolean(input.paused);
  if (input.gapSeconds !== undefined) set["queue.gapSeconds"] = int(input.gapSeconds, 1, 3600, "Gap (seconds)");
  if (input.missedAfterMinutes !== undefined) set["queue.missedAfterMinutes"] = int(input.missedAfterMinutes, 1, 10080, "Missed after (minutes)");
  if (input.missedMode !== undefined) {
    if (!["first", "after", "ask"].includes(input.missedMode)) throw new HttpError(400, "Unknown missed setting");
    set["queue.missedMode"] = input.missedMode;
  }
  if (input.retryMinutes !== undefined) {
    if (!Array.isArray(input.retryMinutes) || input.retryMinutes.length > 10) throw new HttpError(400, "Retries: up to 10 waits in minutes");
    set["queue.retryMinutes"] = input.retryMinutes.map((m) => int(m, 1, 1440, "Each retry wait (minutes)"));
  }
  return set;
}

// "~" is Baileys' placeholder name during pairing-code linking
function accountFrom(user) {
  if (!user?.id) return null;
  const name = [user.name, user.notify].find((n) => n && n !== "~") ?? null;
  return { number: jidDecode(user.id)?.user ?? null, name };
}

function parsePairingPhone(phone) {
  const digits = String(phone).replace(/\D/g, "");
  // A bare 10-digit number has no country code: WhatsApp would pair a different (non-existent) number
  // and the phone only says "check the phone number". E.164 with country code is 11-15 digits.
  if (digits.length === 10) throw new HttpError(400, "Add the country code in front, e.g. 91 for India: 91" + digits);
  if (digits.length < 11 || digits.length > 15) {
    throw new HttpError(400, "Phone number with country code, digits only (e.g. 919876543210)");
  }
  return digits;
}

// One WhatsApp number: its own Baileys socket, session, reconnect timer and status.
// status: connected | connecting | qr_needed | logged_out | disconnected (stopped, needs a manual reconnect)
class Connection {
  constructor(doc) {
    this.id = doc.id;
    this.label = doc.label;
    this.settings = settingsOf(doc);
    this.logger = baseLogger.child({ wa: doc.label });
    this.state = {
      status: "qr_needed",
      account: doc.number ? { number: doc.number, name: doc.name } : null,
      connectedAt: null,
      lastError: null,
      qr: null, // data: URL of the current QR image
      pairingCode: null,
    };
    this.sock = null;
    // Auth state kept in memory for the whole session. Reloading it from the DB for every socket loses
    // the pairing: right after a scan WhatsApp asks for a restart (515) before the new creds are saved.
    this.auth = null;
    this.generation = 0; // bumped for every new socket; events of older sockets are ignored
    this.reconnectTimer = null;
    this.retries = 0;
  }

  // Everyone with access sees the status; the QR / pairing code only goes to connection managers
  status({ withSecrets = false } = {}) {
    const { status, account, connectedAt, lastError, qr, pairingCode } = this.state;
    const base = { id: this.id, label: this.label, status, account, connectedAt, lastError, ...this.settings };
    return withSecrets ? { ...base, qr, pairingCode } : base;
  }

  update(patch) {
    Object.assign(this.state, patch);
    emitTo(accountRoom(this.id), "wa:status", this.status());
    emitTo(permRoom("connection.manage"), "wa:connection", this.status({ withSecrets: true }));
  }

  // Deletes the session; the number is free again (it may be linked to another account then)
  async resetSession() {
    this.auth = null;
    this.state.account = null;
    await clearSession(this.id);
    await WaAccount.updateOne({ _id: this.id }, { $set: { number: null, name: null, connectedAt: null } });
  }

  async closeSocket() {
    this.generation += 1;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const old = this.sock;
    this.sock = null;
    // end() fires a "close" event, but it belongs to an old generation, so it is ignored
    if (old) {
      try {
        old.end(undefined);
      } catch {
        /* already closed */
      }
    }
  }

  scheduleReconnect(reason) {
    const delay = Math.min(RECONNECT_MIN_MS * 2 ** this.retries, RECONNECT_MAX_MS);
    this.retries += 1;
    this.update({ status: "connecting", qr: null, pairingCode: null, lastError: reason });
    this.logger.warn(`WhatsApp disconnected (${reason}), reconnecting in ${delay / 1000}s`);
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.open().catch((err) => this.scheduleReconnect(err.message)), delay);
  }

  // Saves number / name of the linked account; refuses a number that another account already uses
  async saveLinkedAccount(account) {
    const taken = await WaAccount.findOne({ number: account.number, _id: { $ne: this.id } }).lean();
    if (taken) return taken.label;
    await WaAccount.updateOne(
      { _id: this.id },
      { $set: { number: account.number, name: account.name, connectedAt: new Date(this.state.connectedAt) } }
    );
    return null;
  }

  async open({ pairingPhone = null } = {}) {
    await this.closeSocket();
    const gen = this.generation;

    this.auth ??= await loadMongoAuthState(this.id);
    const { state: authState, saveCreds } = this.auth;
    // WhatsApp rejects outdated web versions; fall back to Baileys' built-in one if the lookup fails
    const { version } = await fetchLatestBaileysVersion().catch(() => ({}));
    if (gen !== this.generation) return; // a newer connect/logout happened meanwhile

    const socket = makeWASocket({
      ...(version ? { version } : {}),
      auth: { creds: authState.creds, keys: makeCacheableSignalKeyStore(authState.keys, this.logger) },
      logger: this.logger,
      // A real browser name (guides say pairing codes need one); shows as "Chrome (Windows)" on the phone
      browser: Browsers.windows("Chrome"),
      markOnlineOnConnect: false, // keep notifications on the phone
      syncFullHistory: false,
    });
    this.sock = socket;
    let pairingRequested = false;
    attachInbox(this, socket);

    socket.ev.on("creds.update", (changes) => {
      saveCreds();
      // On a fresh link the profile name arrives a bit after "open" (pairing code even starts with "~")
      if (changes.me && gen === this.generation && this.state.status === "connected") {
        const account = accountFrom(socket.authState.creds.me);
        if (account?.name && account.name !== this.state.account?.name) {
          this.update({ account });
          WaAccount.updateOne({ _id: this.id }, { $set: { name: account.name } }).catch(() => {});
        }
      }
    });

    socket.ev.on("connection.update", async (u) => {
      if (gen !== this.generation) return;
      const { connection, lastDisconnect, qr } = u;

      if (qr) {
        if (pairingPhone) {
          // Pairing code mode: ask for the code once, the QR is not shown
          if (!pairingRequested) {
            pairingRequested = true;
            try {
              const code = await socket.requestPairingCode(pairingPhone);
              if (gen === this.generation) this.update({ status: "qr_needed", qr: null, pairingCode: code, lastError: null });
            } catch (err) {
              if (gen === this.generation) {
                this.update({ status: "qr_needed", pairingCode: null, lastError: `Pairing code failed: ${err.message}` });
              }
            }
          }
        } else {
          this.update({ status: "qr_needed", qr: await QRCode.toDataURL(qr, { margin: 1, width: 320 }), pairingCode: null, lastError: null });
        }
      }

      if (connection === "open") {
        this.retries = 0;
        const account = accountFrom(socket.user);
        this.state.connectedAt = new Date().toISOString();
        const takenBy = account?.number ? await this.saveLinkedAccount(account) : null;
        if (gen !== this.generation) return;
        if (takenBy) {
          // Same phone number scanned for a second account: undo this link
          this.generation += 1;
          await unlinkDevice(socket, this.logger);
          await this.closeSocket();
          await this.resetSession();
          this.update({
            status: "qr_needed",
            account: null,
            connectedAt: null,
            qr: null,
            pairingCode: null,
            lastError: `This number is already connected as "${takenBy}"`,
          });
          return;
        }
        this.update({ status: "connected", account, lastError: null, qr: null, pairingCode: null });
        this.logger.warn(`WhatsApp connected: ${account?.number}`); // warn level so it shows in the logs
        // Make sure the fresh session is in the DB right away
        saveCreds().catch((err) => this.logger.error(`Saving WhatsApp session failed: ${err.message}`));
      }

      if (connection === "close") {
        const code = lastDisconnect?.error?.output?.statusCode;
        const linked = isLinked(socket.authState.creds);
        this.logger.warn(`WhatsApp connection closed: code ${code}, linked ${linked}, ${lastDisconnect?.error?.message ?? ""}`);

        if (code === DisconnectReason.loggedOut) {
          // Logged out from the phone (or the session was removed): the saved session is useless now
          await this.closeSocket();
          await this.resetSession();
          this.update({ status: "logged_out", connectedAt: null, qr: null, pairingCode: null, lastError: "Logged out from WhatsApp" });
          return;
        }
        if (code === DisconnectReason.connectionReplaced) {
          // Another ChatWave backend is using the same session; reconnecting would fight it forever
          await this.closeSocket();
          this.update({
            status: "disconnected",
            qr: null,
            pairingCode: null,
            lastError: "Connection replaced: another ChatWave server is using this session",
          });
          return;
        }
        if (code === DisconnectReason.restartRequired) {
          // Normal right after scanning the QR: WhatsApp asks for a fresh connection
          this.open().catch((err) => this.scheduleReconnect(err.message));
          return;
        }
        if (!linked) {
          // QR / pairing code expired without being used
          await this.closeSocket();
          this.update({ status: "qr_needed", qr: null, pairingCode: null, lastError: pairingPhone ? "Pairing code expired" : "QR code expired" });
          return;
        }
        this.scheduleReconnect(lastDisconnect?.error?.message || `code ${code}`);
      }
    });
  }

  // Server start: reconnect by itself when a session is saved, otherwise wait for "Connect"
  async start() {
    if (await hasSavedSession(this.id)) {
      this.update({ status: "connecting" });
      this.open().catch((err) => this.scheduleReconnect(err.message));
    } else {
      this.update({ status: "qr_needed" });
    }
  }

  // "Connect" button: shows a QR, or a pairing code when a phone number is given
  async connect({ phone } = {}) {
    if (this.state.status === "connected") throw new HttpError(409, "This number is already connected");
    const pairingPhone = phone ? parsePairingPhone(phone) : null;

    // A half-finished pairing must not be reused: start clean unless a real session exists
    if (!(await hasSavedSession(this.id))) {
      await this.closeSocket();
      await this.resetSession();
    }
    this.retries = 0;
    this.update({ status: "connecting", qr: null, pairingCode: null, lastError: null });
    this.open({ pairingPhone }).catch((err) => this.update({ status: "disconnected", lastError: err.message }));
  }

  // "Logout" button: unlink this device from WhatsApp and delete the saved session.
  // Also "Cancel" while a QR / pairing code is shown (then nothing was linked yet: back to qr_needed).
  async logout() {
    const current = this.sock;
    const wasLinked = this.state.status === "connected" || (await hasSavedSession(this.id));
    if (current && this.state.status === "connected") {
      this.generation += 1; // the close event that follows is ours, ignore it
      await unlinkDevice(current, this.logger);
    }
    await this.closeSocket();
    await this.resetSession();
    this.update({ status: wasLinked ? "logged_out" : "qr_needed", connectedAt: null, qr: null, pairingCode: null, lastError: null });
  }
}

// Removes ChatWave from the phone's "Linked devices". Baileys' own logout() only fires the request and
// closes the socket right away, without waiting for WhatsApp's answer; here we wait for it (and log it).
async function unlinkDevice(socket, logger) {
  const jid = socket.authState.creds.me?.id;
  if (!jid) return;
  try {
    await socket.query(
      {
        tag: "iq",
        attrs: { to: S_WHATSAPP_NET, type: "set", xmlns: "md" },
        content: [{ tag: "remove-companion-device", attrs: { jid, reason: "user_initiated" } }],
      },
      15000
    );
    logger.warn("WhatsApp: device unlinked from the phone");
  } catch (err) {
    logger.error(`WhatsApp: unlinking the device failed: ${err.message}`);
  }
}

// ---- All numbers ----

const connections = new Map(); // accountId -> Connection

function get(accountId) {
  const conn = connections.get(String(accountId));
  if (!conn) throw new HttpError(404, "WhatsApp number not found");
  return conn;
}

// Tells every browser to reload the list of numbers (added / removed / renamed)
function announceListChange() {
  emitTo(ROOM_ALL, "wa:accounts", {});
}

export async function startWhatsApp() {
  await removeLegacySessions();
  const docs = await WaAccount.find().sort({ createdAt: 1 });
  for (const doc of docs) {
    const conn = new Connection(doc);
    connections.set(conn.id, conn);
    await conn.start();
  }
}

export async function stopWhatsApp() {
  await Promise.all([...connections.values()].map((c) => c.closeSocket()));
}

// The numbers in creation order; `filter` limits them (null = all)
export function listStatuses({ ids = null, withSecrets = false } = {}) {
  return [...connections.values()].filter((c) => ids === null || ids.includes(c.id)).map((c) => c.status({ withSecrets }));
}

export async function createAccount(label) {
  const doc = await WaAccount.create({ label });
  const conn = new Connection(doc);
  connections.set(conn.id, conn);
  announceListChange();
  return conn.status({ withSecrets: true });
}

// Label and per-number settings
export async function updateAccount(accountId, { label, sendReadReceipts, queue }) {
  const conn = get(accountId);
  const set = {};
  if (label !== undefined) set.label = label;
  if (sendReadReceipts !== undefined) set.sendReadReceipts = Boolean(sendReadReceipts);
  if (queue !== undefined) Object.assign(set, queueSettingsUpdate(queue));
  const doc = await WaAccount.findByIdAndUpdate(accountId, set, { new: true, runValidators: true });
  conn.label = doc.label;
  conn.settings = settingsOf(doc);
  conn.update({});
  if (label !== undefined) announceListChange();
  return conn.status({ withSecrets: true });
}

// Every number's live connection (used by the send queue worker)
export function listConnections() {
  return [...connections.values()];
}

// The live connection of a number (used by the inbox API)
export function getConnection(accountId) {
  return get(accountId);
}

// Removes the number from ChatWave: unlinks the device, deletes the session, the account and its chats
export async function removeAccount(accountId) {
  const conn = get(accountId);
  await conn.logout();
  connections.delete(conn.id);
  await WaAccount.deleteOne({ _id: conn.id });
  await removeInboxData(conn.id, conn.logger);
  announceListChange();
}

export async function connect(accountId, options) {
  const conn = get(accountId);
  await conn.connect(options);
  return conn.status({ withSecrets: true });
}

export async function logout(accountId) {
  const conn = get(accountId);
  await conn.logout();
  return conn.status({ withSecrets: true });
}

// Used by later phases (inbox replies, queue)
export function getSocket(accountId) {
  const conn = connections.get(String(accountId));
  return conn?.state.status === "connected" ? conn.sock : null;
}
