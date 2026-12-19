# Deploying Sastranidhi-OAuth to Zoho Catalyst AppSail

Repeatable procedure for deploying this OAuth2 / OIDC server to **Zoho Catalyst
AppSail**. No secrets are stored in this repo: the Zoho client id/secret and the
production `.env` stay on your machine (both git-ignored).

## Target

| Item | Value |
|---|---|
| Console | https://console.catalyst.zoho.in (India region) |
| Org ID | `60070542435` |
| Project | Sastranidhi-OAuth — ID `32921000000236001` |
| AppSail page | https://console.catalyst.zoho.in/baas/60070542435/project/32921000000236001/Development#/serverless/appsail |
| Environment | `Development` (promote with *Deploy to Production* when ready) |
| Runtime | Node 20 (`stack=node20`) |
| Startup command | `node src/server.js` |
| Port | `9000` (AppSail passes it as `X_ZOHO_CATALYST_LISTEN_PORT`; `src/config/env.js` reads it — never set `PORT` yourself) |

## Before the first deploy

The server **refuses to start** without a reachable MongoDB, so AppSail needs one
from outside Catalyst. (No Redis is needed — sessions, authorization codes and the
token blacklist are stored in MongoDB.)

1. **MongoDB** (e.g. Atlas) — allow connections from Catalyst's IPs (Atlas: Network
   Access → `0.0.0.0/0` or Catalyst's egress IPs).
2. **RSA keys** exist in `keys/` (`node scripts/generate-keys.js` if not). They are packed
   into the zip; reuse the same keys on every deploy or all issued tokens become invalid.
3. **Seed the database once** (from your machine, pointed at the production
   `MONGODB_URI`): `npm run db:migrate && npm run db:seed`.

## Every deploy

### 1. Create `.env.production` (git-ignored, repo root)

Packaged into the zip as `.env`. Copy from `.env.example` and set at least:

```
NODE_ENV=production
ISSUER=https://<appsail-url>            # exact public URL of the AppSail (no trailing slash)
# ALLOWED_ORIGINS: leave unset on Zoho (see Gotchas: CORS)
FRONTEND_BASE_URL=https://<portal>
MONGODB_URI=mongodb+srv://<user>:<password>@<host>/<database>?retryWrites=true&w=majority
SESSION_SECRET=<long random string>
SESSION_COOKIE_DOMAIN=.sastranidhi.org   # only if sharing the SSO cookie across subdomains
JWT_PRIVATE_KEY_PATH=./keys/private.pem
JWT_PUBLIC_KEY_PATH=./keys/public.pem
EMAIL_TRANSPORT=smtp                     # 'console' only logs codes/links
SMTP_HOST=...  SMTP_PORT=587  SMTP_USER=...  SMTP_PASSWORD=...
```

Do **not** set `PORT`. Add the Google/Microsoft/Edmingle variables only if you use them
(see `.env.example`). `ISSUER` must match the final AppSail URL — on first deploy you
only learn the URL after creating the AppSail, so deploy once, then fix `ISSUER` /
`GOOGLE_CALLBACK_URL` etc. in the AppSail console (*Configuration → Environment
Variables*) and restart. Process env wins over the packaged `.env`.

### 2. Build the zip

```
npm run package:catalyst
```

Writes **`sastranidhi-oauth-deploy-catalyst.zip`** (~6 MB, git-ignored) containing
`src/`, `scripts/`, `keys/`, `package.json`, production `node_modules` installed for
**linux-x64** (bcrypt is native; the script aborts if the Linux binary is missing)
and `.env.production` as `.env`. Your local `.env` is never included.
**The zip contains secrets — don't share it.**

Never zip the folder by hand: a Windows `node_modules` breaks on Linux, and PowerShell's
`Compress-Archive` writes backslash paths Linux can't read.

### 3. Get an API token (valid 1 hour)

The console's *Create Deployment* upload is unreliable; use Zoho's upload API.

The Zoho API client (api-console.zoho.in → **Self Client**) supplies a client id and
secret. Keep them in environment variables, never in files in this repo:

```
$env:ZOHO_CLIENT_ID     = "<client id>"
$env:ZOHO_CLIENT_SECRET = "<client secret>"
```

Then either:

**a) Self Client authorization code** — in the Self Client's *Generate Code* tab use scope
`ZohoCatalyst.appsail.CREATE`, a 10-minute validity, then exchange it:

```
curl.exe -X POST "https://accounts.zoho.in/oauth/v2/token" `
  -d "grant_type=authorization_code" -d "client_id=$env:ZOHO_CLIENT_ID" `
  -d "client_secret=$env:ZOHO_CLIENT_SECRET" -d "code=<GENERATED CODE>"
```

**b) Client credentials**:

```
curl.exe -X POST "https://accounts.zoho.in/oauth/v2/token" `
  -d "grant_type=client_credentials" -d "client_id=$env:ZOHO_CLIENT_ID" `
  -d "client_secret=$env:ZOHO_CLIENT_SECRET" `
  -d "scope=ZohoCatalyst.appsail.CREATE" -d "soid=60070542435"
```

Copy `access_token` from the response.

### 4. Upload

PowerShell 5.1 strips quotes from inline JSON (Zoho then answers `INVALID_INPUT`), so
put the config in a file:

```
'{"startup_command":"node src/server.js","port":"9000"}' | Set-Content cfg.json -NoNewline

curl.exe -X POST "https://console.catalyst.zoho.in/baas/v1/project/32921000000236001/appsail" `
  -H "environment: Development" -H "CATALYST-ORG: 60070542435" -H "Authorization: Bearer <ACCESS_TOKEN>" `
  -F "code=@sastranidhi-oauth-deploy-catalyst.zip;type=application/zip" -F "configuration=<cfg.json" `
  -F "name=sastranidhi-oauth" -F "stack=node20" -F "memory=512"
```

This **creates** an AppSail. Zoho doesn't document what happens when the name already
exists, so for each rollout use a new name (`sastranidhi-oauth-v2`, `-v3`, …), verify
it, repoint the portal/child apps, then delete the old one. Delete `cfg.json` afterwards.

### 5. Verify

- `<appsail-url>/health` → 200
- `<appsail-url>/oidc/jwks` → returns the public JWK
- `<appsail-url>/.well-known/openid-configuration` shows `issuer` equal to your `ISSUER`
- `<appsail-url>/health/db` → 200
- AppSail → **Logs** shows `MongoDB connection verified`

### 6. Point clients at it

Update `ISSUER`, `GOOGLE_CALLBACK_URL` / `MICROSOFT_CALLBACK_URL` (and the redirect URIs
registered in the Google/Microsoft consoles) and the portal's/child apps' OAuth server
URL to the new AppSail URL.

## Deployments

| AppSail | ID | URL | Notes |
|---|---|---|---|
| `sastranidhi-oauth` | `32921000000464003` | `…sastranidhi-oauth-50044543033…` | 2026-10-29 first upload (needed Redis, never started); **deleted 2026-10-29** |
| `sastranidhi-oauth-v2` | `32921000000465001` | `https://sastranidhi-oauth-v2-50044543033.development.catalystappsail.in` | 2026-10-29 — sessions/codes/blacklist in MongoDB (no Redis). Health 200, db connected; **deleted 2026-10-30** |
| `sastranidhi-oauth-v3` | `32921000000465006` | `https://sastranidhi-oauth-v3-50044543033.development.catalystappsail.in` | 2026-10-30 — updated ALLOWED_ORIGINS / FRONTEND_BASE_URL; superseded by v4 |
| `sastranidhi-oauth-v4` | `32921000000437012` | `https://sastranidhi-oauth-v4-50044543033.development.catalystappsail.in` | 2026-10-30 — app CORS disabled (ALLOWED_ORIGINS empty); Zoho handles CORS. Current |

Record each deployment here (name, ID, URL, date, what changed).

## Gotchas

0. **CORS.** Zoho AppSail adds its own CORS headers. Leave `ALLOWED_ORIGINS` empty so the app does not add a second set (browsers reject a duplicated `Access-Control-Allow-Origin`). Configure allowed origins in the AppSail console instead.

1. **Startup exits immediately** → check Logs. Usual causes: unreachable MongoDB,
   missing `SESSION_SECRET`/`ISSUER`, or `keys/` missing.
2. **Issuer mismatch** → child apps reject tokens if `ISSUER` differs from the URL they
   call. Keep them identical, including `https`.
3. **Cookies** → `app.js` already sets `trust proxy`, so secure session cookies work behind
   AppSail's proxy.
4. **Logs** → `logs/` on the instance is ephemeral; use the AppSail Logs page.
5. **Secrets in chat/tickets** → if the Zoho client secret was ever pasted somewhere
   shared, regenerate it in api-console.zoho.in.

## Rolling back

AppSail → **Deployments** lists previous deployments; redeploy an earlier one, or keep the
previous versioned AppSail until the new one is verified.
