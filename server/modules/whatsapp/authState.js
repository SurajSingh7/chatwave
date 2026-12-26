import mongoose from "mongoose";
import { BufferJSON, initAuthCreds, proto } from "@whiskeysockets/baileys";

// One document per Baileys key and WhatsApp account: _id "<accountId>:<key>" ("creds", "session-<id>",
// "pre-key-<id>", ...). The value is stored as a BufferJSON string so Buffers/Uint8Arrays survive.
const waAuthSchema = new mongoose.Schema(
  { _id: String, accountId: { type: String, required: true, index: true }, data: { type: String, required: true } },
  { versionKey: false }
);
const WaAuth = mongoose.model("WaAuth", waAuthSchema, "wa_auth");

const encode = (value) => JSON.stringify(value, BufferJSON.replacer);
const decode = (data) => JSON.parse(data, BufferJSON.reviver);
const docId = (accountId, key) => `${accountId}:${key}`;

// Writes still running. Baileys doesn't always await its saves, so a clear must wait for them,
// otherwise a late write brings deleted keys back.
const inflight = new Set();
function track(promise) {
  inflight.add(promise);
  promise.finally(() => inflight.delete(promise)).catch(() => {});
  return promise;
}

// A device is linked once WhatsApp confirmed the pairing: creds.account is set then (QR and pairing code).
// creds.registered is NOT usable: Baileys only sets it in the pairing-code flow.
export function isLinked(creds) {
  return Boolean(creds?.me && creds?.account);
}

export async function hasSavedSession(accountId) {
  const doc = await WaAuth.findById(docId(accountId, "creds")).lean();
  return Boolean(doc && isLinked(decode(doc.data)));
}

export async function clearSession(accountId) {
  await Promise.allSettled([...inflight]);
  await WaAuth.deleteMany({ accountId });
}

// Keys from the single-number version (no accountId) can't be used any more
export async function removeLegacySessions() {
  const { deletedCount } = await WaAuth.deleteMany({ accountId: { $exists: false } });
  if (deletedCount) console.log(`Removed ${deletedCount} old single-number WhatsApp session keys`);
}

// MongoDB version of Baileys' useMultiFileAuthState, per account. Baileys requires every key change to
// be saved at once, otherwise messages stop decrypting; set() writes all changes in one bulkWrite.
export async function loadMongoAuthState(accountId) {
  const credsDoc = await WaAuth.findById(docId(accountId, "creds")).lean();
  const creds = credsDoc ? decode(credsDoc.data) : initAuthCreds();

  const keys = {
    async get(type, ids) {
      const docs = await WaAuth.find({ _id: { $in: ids.map((id) => docId(accountId, `${type}-${id}`)) } }).lean();
      const byId = new Map(docs.map((d) => [d._id, d.data]));
      const result = {};
      for (const id of ids) {
        const raw = byId.get(docId(accountId, `${type}-${id}`));
        if (!raw) continue;
        let value = decode(raw);
        if (type === "app-state-sync-key") value = proto.Message.AppStateSyncKeyData.fromObject(value);
        result[id] = value;
      }
      return result;
    },
    async set(data) {
      const ops = [];
      for (const type in data) {
        for (const id in data[type]) {
          const value = data[type][id];
          const _id = docId(accountId, `${type}-${id}`);
          ops.push(
            value
              ? { updateOne: { filter: { _id }, update: { $set: { accountId, data: encode(value) } }, upsert: true } }
              : { deleteOne: { filter: { _id } } }
          );
        }
      }
      if (ops.length) await track(WaAuth.bulkWrite(ops, { ordered: false }));
    },
  };

  const saveCreds = () =>
    track(
      WaAuth.updateOne({ _id: docId(accountId, "creds") }, { $set: { accountId, data: encode(creds) } }, { upsert: true }).exec()
    );

  return { state: { creds, keys }, saveCreds };
}
