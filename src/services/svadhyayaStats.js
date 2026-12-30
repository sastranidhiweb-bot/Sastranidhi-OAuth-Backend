// Library totals owned by Svadhyaya, cached so homepage polling does not reach it on every request.
const env = require('../config/env');

const FIELDS = ['sastras', 'courses', 'publications'];
const CACHE_MS = 60 * 1000;

let values = { sastras: null, courses: null, publications: null };
let loaded = false;
let expiresAt = 0;
let pending = null;

async function refresh() {
  try {
    const response = await fetch(env.svadhyayaStatsUrl, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { data } = await response.json();
    if (!FIELDS.every((key) => Number.isSafeInteger(data?.[key]) && data[key] >= 0)) {
      throw new Error('Invalid response');
    }
    values = Object.fromEntries(FIELDS.map((key) => [key, data[key]]));
    loaded = true;
  } catch (err) {
    console.error('Unable to load Svadhyaya statistics:', err.message);
  }
  expiresAt = Date.now() + CACHE_MS;
  pending = null;
  return values;
}

// Only the first load is awaited; later refreshes serve the last good totals meanwhile.
async function get() {
  if (!pending && Date.now() >= expiresAt) pending = refresh();
  return loaded || !pending ? values : pending;
}

module.exports = { get };
