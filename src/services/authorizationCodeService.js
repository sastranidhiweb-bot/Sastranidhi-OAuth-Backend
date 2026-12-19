// src/services/authorizationCodeService.js
//
// Authorization codes are short-lived (60s) and single-use by design. They
// live in the kv_entries collection (services/kvStore.js), which expires
// entries on its own and can atomically read-and-delete one.

const kvStore = require('./kvStore');
const { generateOpaqueToken } = require('../utils/crypto');

const CODE_TTL_SECONDS = 60;
const KEY_PREFIX = 'oauth:code:';

async function issueCode({ userId, clientId, redirectUri, scope, codeChallenge, codeChallengeMethod, nonce }) {
  const code = generateOpaqueToken();
  await kvStore.set(
    `${KEY_PREFIX}${code}`,
    {
      userId,
      clientId,
      redirectUri,
      scope,
      codeChallenge: codeChallenge || null,
      codeChallengeMethod: codeChallengeMethod || null,
      nonce: nonce || null,
    },
    CODE_TTL_SECONDS
  );
  return code;
}

// Single-use: take() reads and deletes in one atomic step, so two requests
// presenting the same code can never both succeed.
async function consumeCode(code) {
  return kvStore.take(`${KEY_PREFIX}${code}`);
}

module.exports = { issueCode, consumeCode };
