// scripts/package-catalyst.js
//
// Builds sastranidhi-oauth-deploy-catalyst.zip for Zoho Catalyst AppSail.
//
// The zip holds src/, package.json, production-only node_modules (pure JavaScript,
// no native binaries), keys/ and — if present — .env.production renamed to .env.
// Your local .env is never included.
//
// The zip contains secrets (signing keys + .env). Do not share or commit it.
//
// Usage: npm run package:catalyst

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const stage = path.join(root, '.catalyst-build');
const zipName = 'sastranidhi-oauth-deploy-catalyst.zip';
const zipPath = path.join(root, zipName);

function run(cmd, cwd, extraEnv = {}) {
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
}

function fail(msg) {
  console.error(`[package] ${msg}`);
  process.exit(1);
}

// --- preflight -------------------------------------------------------------
for (const f of ['keys/private.pem', 'keys/public.pem']) {
  if (!fs.existsSync(path.join(root, f))) {
    fail(`${f} is missing. Run \`node scripts/generate-keys.js\` first.`);
  }
}

// --- stage -----------------------------------------------------------------
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage);

for (const entry of ['src', 'scripts', 'keys']) {
  fs.cpSync(path.join(root, entry), path.join(stage, entry), { recursive: true });
}
for (const file of ['package.json', 'package-lock.json']) {
  fs.copyFileSync(path.join(root, file), path.join(stage, file));
}

const prodEnv = path.join(root, '.env.production');
if (fs.existsSync(prodEnv)) {
  fs.copyFileSync(prodEnv, path.join(stage, '.env'));
  console.log('[package] included .env.production as .env');
} else {
  console.log('[package] no .env.production found — set env vars in the AppSail console instead');
}

// --- dependencies ----------------------------------------------------------
console.log('[package] installing production dependencies ...');
run('npm ci --omit=dev', stage);

// A binary built on this machine would crash on AppSail ("invalid ELF header").
const native = fs
  .readdirSync(path.join(stage, 'node_modules'), { recursive: true })
  .filter((f) => f.endsWith('.node'));
if (native.length) fail(`native binaries found (${native.join(', ')}) — aborting.`);

// --- zip -------------------------------------------------------------------
// `tar -a` writes forward-slash paths; PowerShell Compress-Archive does not.
fs.rmSync(zipPath, { force: true });
// Use Windows' bsdtar explicitly: a GNU tar earlier on PATH (Git Bash) can't write zips.
const tar =
  process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
run(`"${tar}" -a -c -f "${zipPath}" ${fs.readdirSync(stage).join(' ')}`, stage);
fs.rmSync(stage, { recursive: true, force: true });

const mb = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(1);
console.log(`[package] wrote ${zipName} (${mb} MB)`);
