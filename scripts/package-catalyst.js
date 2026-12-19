// scripts/package-catalyst.js
//
// Builds sastranidhi-oauth-deploy-catalyst.zip for Zoho Catalyst AppSail.
//
// The zip holds src/, package.json, production-only node_modules installed for
// linux-x64 (bcrypt is a native module), keys/ and — if present — .env.production
// renamed to .env. Your local .env is never included.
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

// --- dependencies for the Linux target ------------------------------------
console.log('[package] installing production dependencies for linux-x64 ...');
run('npm ci --omit=dev --ignore-scripts=false', stage, {
  npm_config_target_platform: 'linux',
  npm_config_target_arch: 'x64',
  npm_config_target_libc: 'glibc',
});

const bcryptBinary = path.join(stage, 'node_modules/bcrypt/lib/binding/napi-v3/bcrypt_lib.node');
if (!fs.existsSync(bcryptBinary)) fail('bcrypt Linux binary missing — aborting.');
// ELF magic number (0x7f 'E' 'L' 'F') proves it is not the Windows build.
const magic = fs.readFileSync(bcryptBinary).subarray(0, 4);
if (magic[0] !== 0x7f || magic.toString('latin1', 1, 4) !== 'ELF') {
  fail('bcrypt binary is not a Linux ELF file — aborting.');
}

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
