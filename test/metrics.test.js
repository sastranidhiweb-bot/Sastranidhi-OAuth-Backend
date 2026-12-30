const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

process.env.PORT = '4000';
process.env.ISSUER = 'http://localhost:4000';
process.env.MONGODB_URI = 'mongodb://localhost/test';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.ALLOWED_ORIGINS = 'https://sastranidhi.org';

const express = require('express');
const metrics = require('../src/models/websiteMetricsModel');
const { WebsiteMetrics, User } = require('../src/db/schemas');
const router = require('../src/routes/metrics');
const svadhyayaStats = require('../src/services/svadhyayaStats');

test('Svadhyaya totals are cached and the last good values survive failures', async (t) => {
  let now = 1000;
  let reply = async () => { throw new Error('offline'); };
  let calls = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', () => { calls += 1; return reply(); });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const json = (data) => async () => new Response(JSON.stringify({ success: true, data }));

  assert.deepEqual(await svadhyayaStats.get(), { sastras: null, courses: null, publications: null });
  now += 61000;
  const totals = { sastras: 42, courses: 3, publications: 2 };
  reply = json(totals);
  assert.deepEqual(await svadhyayaStats.get(), totals);
  assert.deepEqual(await svadhyayaStats.get(), totals);
  assert.equal(calls, 2);
  now += 61000;
  reply = json({ sastras: -1, courses: 3, publications: 2 });
  await svadhyayaStats.get();
  await settle();
  assert.equal(calls, 3);
  assert.deepEqual(await svadhyayaStats.get(), totals);
});

test('metrics increment the total and source atomically', async () => {
  const original = WebsiteMetrics.updateOne;
  const calls = [];
  WebsiteMetrics.updateOne = async (...args) => { calls.push(args); };
  try {
    await metrics.recordHit('svadhyaya');
    assert.deepEqual(calls[0], [
      { _id: 'site' },
      { $inc: { hits: 1, 'sources.svadhyaya': 1 } },
      { upsert: true, setDefaultsOnInsert: false },
    ]);
    await assert.rejects(metrics.recordHit('invalid'));
  } finally {
    WebsiteMetrics.updateOne = original;
  }
});

test('new counters start at zero and ignore stored library figures', async () => {
  const original = WebsiteMetrics.findById;
  const originalCount = User.countDocuments;
  const originalStats = svadhyayaStats.get;
  svadhyayaStats.get = async () => ({ sastras: 42, courses: 3, publications: 2 });
  WebsiteMetrics.findById = () => ({ lean: async () => null });
  let count = 10;
  User.countDocuments = async () => count;
  try {
    const result = await metrics.get();
    assert.equal(result.hits, 0);
    assert.deepEqual(result.sources, { sastranidhi: 0, svadhyaya: 0, vislesaka: 0, pariprashna: 0, pravacana: 0 });
    assert.deepEqual([result.users, result.sastras, result.courses, result.publications], [10, 42, 3, 2]);
    count = 11;
    WebsiteMetrics.findById = () => ({ lean: async () => ({ hits: 4, sastras: 500 }) });
    const next = await metrics.get();
    assert.deepEqual([next.users, next.hits, next.sastras], [11, 4, 42]);
  } finally {
    svadhyayaStats.get = originalStats;
    WebsiteMetrics.findById = original;
    User.countDocuments = originalCount;
  }
});

test('beacons count approved sources and tracker only runs on production hosts', async () => {
  const hits = [];
  metrics.recordHit = async (source) => { hits.push(source); };
  metrics.get = async () => ({ hits: hits.length });
  const app = express();
  app.use('/metrics', router);
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ error: err.errorCode }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}/metrics`;
  const hit = (origin, event) => fetch(`${base}/hit`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ event }),
  });
  try {
    assert.equal((await hit('https://svadhyaya.sastranidhi.org', 'visit')).status, 204);
    assert.equal((await hit('https://vislesaka.sastranidhi.org', 'visit')).status, 204);
    assert.equal((await hit('https://qna.sastranidhi.org', 'visit')).status, 204);
    assert.equal((await hit('https://sastranidhi.org', 'visit')).status, 204);
    assert.equal((await hit('https://sastranidhi.org', 'pravacana')).status, 204);
    assert.equal((await hit('https://qna.sastranidhi.org', 'pravacana')).status, 400);
    assert.equal((await hit('https://evil.example.test', 'visit')).status, 400);
    assert.equal((await hit('http://localhost:5173', 'visit')).status, 400);
    assert.equal((await hit('constructor', 'visit')).status, 400);
    assert.deepEqual(hits, ['svadhyaya', 'vislesaka', 'pariprashna', 'sastranidhi', 'pravacana']);
    assert.deepEqual(await (await fetch(base)).json(), { hits: 5 });
    const script = await fetch(`${base}/tracker.js`);
    assert.equal(script.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const code = await script.text();
    const sent = [];
    const runTracker = (hostname) => vm.runInNewContext(code, {
      location: { protocol: 'https:', hostname },
      document: { currentScript: { src: 'https://auth.sastranidhi.org/metrics/tracker.js' } },
      window: { dispatchEvent() {} }, Event, URL, URLSearchParams, console,
      fetch: (...args) => { sent.push(args); return Promise.resolve(); },
    });
    runTracker('localhost');
    assert.equal(sent.length, 0);
    runTracker('svadhyaya.sastranidhi.org');
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], 'https://auth.sastranidhi.org/metrics/hit');
    assert.equal(sent[0][1].body.toString(), 'event=visit');
    assert.equal(sent[0][1].credentials, 'omit');
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});

test('local test router explicitly permits only the development site', async () => {
  const hits = [];
  metrics.recordHit = async (source) => { hits.push(source); };
  const app = express();
  app.use('/metrics', router.createMetricsRouter({ allowLocalhost: true }));
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ error: err.errorCode }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}/metrics`;
    const response = await fetch(`${base}/hit`, {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/x-www-form-urlencoded' },
      body: 'event=visit',
    });
    assert.equal(response.status, 204);
    assert.deepEqual(hits, ['sastranidhi']);
    const code = await (await fetch(`${base}/tracker.js`)).text();
    const sent = [];
    vm.runInNewContext(code, {
      location: { protocol: 'http:', hostname: 'localhost', port: '5173' },
      document: { currentScript: { src: `${base}/tracker.js` } },
      window: { dispatchEvent() {} }, Event, URL, URLSearchParams, console,
      fetch: (...args) => { sent.push(args); return Promise.resolve(); },
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], `${base}/hit`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});

test('application exposes public stats through CORS and beacons without a session', async () => {
  metrics.get = async () => ({ hits: 7 });
  metrics.recordHit = async () => {};
  const app = require('../src/app');
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}/metrics`;
    const stats = await fetch(base, { headers: { origin: 'https://sastranidhi.org' } });
    assert.equal(stats.status, 200);
    assert.equal(stats.headers.get('access-control-allow-origin'), 'https://sastranidhi.org');
    assert.deepEqual(await stats.json(), { hits: 7 });
    const beacon = await fetch(`${base}/hit`, {
      method: 'POST',
      headers: { origin: 'https://svadhyaya.sastranidhi.org', 'content-type': 'application/x-www-form-urlencoded' },
      body: 'event=visit',
    });
    assert.equal(beacon.status, 204);
    assert.equal(beacon.headers.get('set-cookie'), null);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
