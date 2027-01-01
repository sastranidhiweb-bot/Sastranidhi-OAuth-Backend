// scripts/create-test-user.js
//
// Creates (or leaves alone, if it already exists) a verified, active user
// for testing login. The password is hashed with bcrypt exactly like a real
// signup. Safe to re-run.
//
// Usage:
//   node scripts/create-test-user.js [--email test@sastranidhi.org] [--username testuser] [--password '...']

require('dotenv').config();
const bcrypt = require('bcryptjs');

const db = require('../src/config/db');
const env = require('../src/config/env');
const userModel = require('../src/models/userModel');

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {};
  for (let i = 0; i < args.length; i += 2) out[args[i].replace(/^--/, '')] = args[i + 1];
  return out;
}

async function main() {
  const args = parseArgs();
  const email = args.email || 'test@sastranidhi.org';
  const username = args.username || 'testuser';
  const password = args.password || 'SastraTest#2026';

  await db.connect();

  const existing = (await userModel.findByEmail(email)) || (await userModel.findByUsername(username));
  if (existing) {
    console.log(`[test-user] already exists: ${existing.email} (${existing.username}) — nothing changed`);
  } else {
    const passwordHash = await bcrypt.hash(password, env.security.bcryptSaltRounds);
    const user = await userModel.create({
      email,
      username,
      passwordHash,
      firstName: 'Test',
      lastName: 'User',
      emailVerifiedAt: new Date(),
    });
    console.log(`[test-user] created ${user.email} (${user.username}), id ${user.id}`);
  }

  await db.disconnect();
}

main().catch((err) => {
  console.error('[test-user] Failed:', err.message);
  process.exit(1);
});
