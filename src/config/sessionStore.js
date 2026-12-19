// src/config/sessionStore.js
//
// express-session store backed by MongoDB (via services/kvStore.js). The
// SSO session lives here, which is what makes "silent SSO" possible.

const session = require('express-session');
const kvStore = require('../services/kvStore');

// Shared with the admin force-logout endpoint (models/sessionModel.js), which
// deletes a specific session's key directly -- both need the exact same
// prefix or they'd silently disagree about where sessions live.
const SESSION_KEY_PREFIX = 'sastranidhi:sess:';
const DEFAULT_TTL_SECONDS = 86400;

function ttlFor(sess) {
  const expires = sess && sess.cookie && sess.cookie.expires;
  if (!expires) return DEFAULT_TTL_SECONDS;
  return Math.max(1, Math.ceil((new Date(expires).getTime() - Date.now()) / 1000));
}

class MongoSessionStore extends session.Store {
  get(sid, cb) {
    kvStore.get(SESSION_KEY_PREFIX + sid).then((sess) => cb(null, sess), cb);
  }

  set(sid, sess, cb) {
    kvStore.set(SESSION_KEY_PREFIX + sid, sess, ttlFor(sess)).then(() => cb(null), cb);
  }

  destroy(sid, cb) {
    kvStore.del(SESSION_KEY_PREFIX + sid).then(() => cb(null), cb);
  }

  touch(sid, sess, cb) {
    kvStore.touch(SESSION_KEY_PREFIX + sid, ttlFor(sess)).then(() => cb(null), cb);
  }
}

module.exports = { MongoSessionStore, SESSION_KEY_PREFIX };
