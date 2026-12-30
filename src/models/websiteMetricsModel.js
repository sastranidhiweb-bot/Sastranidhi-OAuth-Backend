const { WebsiteMetrics, User } = require('../db/schemas');
const svadhyayaStats = require('../services/svadhyayaStats');

const ID = 'site';
const SOURCES = ['sastranidhi', 'svadhyaya', 'vislesaka', 'pariprashna', 'pravacana'];

async function get() {
  const [metrics, users, library] = await Promise.all([
    WebsiteMetrics.findById(ID).lean(),
    User.countDocuments({}),
    svadhyayaStats.get(),
  ]);
  return {
    hits: metrics?.hits ?? 0,
    users,
    sources: Object.fromEntries(SOURCES.map((source) => [source, metrics?.sources?.[source] ?? 0])),
    ...library,
  };
}

async function recordHit(source) {
  if (!SOURCES.includes(source)) throw new Error('Invalid hit source');
  await WebsiteMetrics.updateOne(
    { _id: ID },
    { $inc: { hits: 1, [`sources.${source}`]: 1 } },
    { upsert: true, setDefaultsOnInsert: false }
  );
}

module.exports = { get, recordHit, SOURCES };
