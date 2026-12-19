# Deploying the backend to Zoho Catalyst AppSail

The API in `server/` runs on **Zoho Catalyst AppSail**. This is the repeatable
procedure. No secrets are stored in this repo — they live in AppSail's
environment variables.

## Target

| Item | Value |
|---|---|
| Console | https://console.catalyst.zoho.in (India region) |
| Org ID | `60070542435` |
| Project | Vislesaka — ID `32921000000349005` |
| Environment | `Development` (promote with *Deploy to Production* when ready) |
| AppSail | `vislesaka-backend` — ID `32921000000349031` |
| Runtime | Node 20 |
| Startup command | `node dist/server.js` |
| URL | `https://vislesaka-backend-50046428865.development.catalystappsail.in` |

The client reads this URL from `client/.env.production` (`VITE_API_URL`).
The listen port is supplied by AppSail through `X_ZOHO_CATALYST_LISTEN_PORT`
(`server/src/config/env.ts` maps it to `PORT`) — do not set `PORT` yourself.

## Every deploy (about 3 minutes)

The Catalyst console's *Create Deployment* upload has been unreliable (Zoho support
confirmed and pointed us to the upload API), so deploy with the API:

1. **Package** — from `server/`:
   ```
   npm run package:catalyst
   ```
   Builds `dist/`, installs production-only dependencies for `linux-x64`, and writes
   **`server/catalyst-deploy.zip`** (~27 MB, git-ignored). If `server/.env.production`
   exists (git-ignored; holds the production settings) it is included in the zip as
   `.env`; your own `server/.env` is never included. **The zip then contains secrets —
   don't share it.**
2. **Get a token** at https://api-console.zoho.in → Self Client → Generate Code with scope
   `ZohoCatalyst.appsail.CREATE` (or exchange client id/secret with `grant_type=client_credentials`,
   `soid=<org id>`). Tokens last 1 hour. Never commit client id/secret/token.
3. **Upload** (PowerShell; put the JSON in a file — PowerShell 5.1 strips quotes from
   inline JSON and Zoho answers `INVALID_INPUT`):
   ```
   '{"startup_command":"node dist/server.js","port":"9000"}' | Set-Content cfg.json -NoNewline
   curl.exe -X POST "https://console.catalyst.zoho.in/baas/v1/project/32921000000349005/appsail" `
     -H "environment: Development" -H "CATALYST-ORG: 60070542435" -H "Authorization: Bearer <TOKEN>" `
     -F "code=@catalyst-deploy.zip;type=application/zip" -F "configuration=<cfg.json" `
     -F "name=<APPSAIL NAME>" -F "stack=node20" -F "memory=512"
   ```
   This **creates** an AppSail. Zoho's docs don't say what it does with an existing name or
   its environment variables, so use a new name for each rollout (next: `-v4`), check it, then
   point the client at it and delete the old one.
4. **Check** `<url>/health` → 200, and `<url>/api/v1/cantos/1/chapters/2/verses/4/full`.
5. **Switch the site**: set `VITE_API_URL` in `client/.env.production` to the new URL and rebuild the client.

### Current deployments

| AppSail | ID | URL | Notes |
|---|---|---|---|
| `vislesaka-backend` | `32921000000349031` | `…vislesaka-backend-50046428865.development.catalystappsail.in` | older deployment, settings kept in the Catalyst console |
| `vislesaka-backend-v2` | `32921000000376008` | `https://vislesaka-backend-v2-50046428865.development.catalystappsail.in` | created 2026-10-18 via the API with the verse-screen endpoint; **deleted 2026-10-18** (superseded by v4) |
| `vislesaka-backend-v3` | `32921000000388009` | `https://vislesaka-backend-v3-50046428865.development.catalystappsail.in` | 2026-10-18 — adds profile/password, admin screens, reports/search/PPT; **deleted 2026-10-18** (superseded by v4) |
| `vislesaka-backend-v4` | `32921000000395006` | `https://vislesaka-backend-v4-50046428865.development.catalystappsail.in` | 2026-10-18 — BBT translation editions admin-only; **deleted 2026-10-19** (superseded by v5) |
| `vislesaka-backend-v5` | `32921000000394011` | `https://vislesaka-backend-v5-50046428865.development.catalystappsail.in` | 2026-10-19 — BBT admin-only plus Analysis (`/reports`, `/analysis`, `/insights`) admin-only; **deleted 2026-10-23** (superseded by v6) |
| `vislesaka-backend-v6` | `32921000000459003` | `https://vislesaka-backend-v6-50046428865.development.catalystappsail.in` | 2026-10-23 — adds public verse text search `/api/v1/verse-lookup` (diacritic-insensitive); **deleted 2026-10-25** (superseded by v7) |
| `vislesaka-backend-v7` | `32921000000462001` | `https://vislesaka-backend-v7-50046428865.development.catalystappsail.in` | 2026-10-25 — adds Razorpay donations (`/api/v1/donations/*`, sandbox `rzp_test_` keys in the packaged `.env`), admin User Management / Approve Users endpoints; DB migrations 5 and 6 already applied. Verified health 200, donation config enabled, test order created, webhook bad signature 401, BBT hidden, Analysis/admin 401 without login |

## Environment variables

Either set in AppSail → Configuration, or packaged in server/.env.production (see above; process env wins over the file).

| Variable | Value / note |
|---|---|
| `DB_HOST` | `103.21.58.193` |
| `DB_PORT` | `1433` |
| `DB_NAME` | `BhagavataPurana` |
| `DB_USER` | `Sastranidhi` |
| `DB_PASSWORD` | **secret** — in the console only |
| `DB_ENCRYPT` | `true` |
| `DB_TRUST_SERVER_CERTIFICATE` | `false` — see gotcha 1 |
| `DB_POOL_MIN` / `DB_POOL_MAX` | `2` / `10` |
| `JWT_ACCESS_SECRET` | **secret** — in the console only |
| `JWT_REFRESH_SECRET` | **secret** — in the console only |
| `JWT_ACCESS_EXPIRES_IN` | `15m` |
| `JWT_REFRESH_EXPIRES_IN_DAYS` | `30` |
| `BCRYPT_SALT_ROUNDS` | `12` |
| `LEGACY_MEDIA_BASE_URL` | `https://puranatilakam.com` |
| `LOG_LEVEL` | `info` |

Also required in production — **check these are set** (not visible in the
screenshots this list was written from):

| Variable | Why |
|---|---|
| `NODE_ENV` | `production` |
| `CORS_ORIGINS` | comma-separated list of the real site origins; the browser is blocked otherwise |
| `FRONTEND_BASE_URL` | used in password-reset links |
| `EMAIL_TRANSPORT` + `SMTP_*`, `EMAIL_FROM` | `console` only logs reset links; use `smtp` for real email |

Everything else has a default in `server/src/config/env.ts`.

## Gotchas

1. **Booleans.** `DB_ENCRYPT` and `DB_TRUST_SERVER_CERTIFICATE` are read with
   `z.coerce.boolean()`, so the *string* `"false"` becomes `true`. The console
   value `false` therefore still trusts the server certificate — which the DB
   needs (its certificate is self-signed). To really turn it off, remove the
   variable… and the connection will then fail. Leave it as is until the DB
   gets a trusted certificate.
2. **Native module.** `bcrypt` is native. The script installs for `linux-x64`
   and aborts if the Linux binary is missing. Never zip a Windows
   `node_modules` by hand.
3. **Uploads are not persistent.** Admin lecture uploads go to `uploads/` on the
   instance, which is lost on redeploy/restart. Fine today (media is served
   from `LEGACY_MEDIA_BASE_URL`); needs object storage before relying on it.
4. **Database firewall.** `103.21.58.193` must accept connections from
   Catalyst's servers.
5. **Zip format.** The script uses `tar -a` to write the zip. Windows
   PowerShell's `Compress-Archive` writes backslash paths that break on Linux.
6. **Create vs update.** The API in Zoho's docs
   (`POST /baas/v1/project/<id>/appsail`) *creates a new* AppSail. For this
   existing one, use **Create Deployment** in the console.

## Rolling back

AppSail → **Deployments** lists previous deployments; redeploy an earlier one
from there.
