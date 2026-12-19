// src/services/kvStore.js
//
// Tiny key/value store with per-key expiry, backed by the kv_entries MongoDB
// collection. Replaces the Redis calls this server used to make (SSO sessions,
// authorization codes, access-token blacklist).
//
// MongoDB's TTL monitor only sweeps about once a minute, so every read also
// filters on expires_at -- an expired key is never returned.

const { KvEntry } = require('../db/schemas');

async function set(key, value, ttlSeconds) {
  await KvEntry.updateOne(
    { _id: key },
    { $set: { value: JSON.stringify(value), expires_at: new Date(Date.now() + ttlSeconds * 1000) } },
    { upsert: true }
  );
}

async function get(key) {
  const entry = await KvEntry.findOne({ _id: key, expires_at: { $gt: new Date() } }).lean();
  return entry ? JSON.parse(entry.value) : null;
}

/** Atomically reads and deletes a key, so a single-use value can never be consumed twice. */
async function take(key) {
  const entry = await KvEntry.findOneAndDelete({ _id: key }).lean();
  if (!entry || entry.expires_at <= new Date()) return null;
  return JSON.parse(entry.value);
}

async function del(key) {
  await KvEntry.deleteOne({ _id: key });
}

/** Resets a key's expiry without rewriting its value. */
async function touch(key, ttlSeconds) {
  await KvEntry.updateOne({ _id: key }, { $set: { expires_at: new Date(Date.now() + ttlSeconds * 1000) } });
}

module.exports = { set, get, take, del, touch };
