// Explicit local-only portal: authentication and admin changes affect production.
const path = require('path');
const dotenv = require('dotenv');

const loaded = dotenv.config({ path: path.join(__dirname, '..', '.env.production'), override: true });
if (loaded.error) throw loaded.error;
if (!loaded.parsed.MONGODB_URI) throw new Error('MONGODB_URI is required in .env.production');

process.env.NODE_ENV = 'development';
process.env.PORT = '44041';
process.env.FRONTEND_BASE_URL = 'http://localhost:5173';
process.env.ALLOWED_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';
process.env.SESSION_COOKIE_NAME = 'sastranidhi.localprod.sid';
delete process.env.SESSION_COOKIE_DOMAIN;
delete process.env.X_ZOHO_CATALYST_LISTEN_PORT;
delete process.env.FORCE_HTTPS_PROXY;

const mongoose = require('mongoose');
mongoose.set('autoCreate', false);
mongoose.set('autoIndex', false);

const express = require('express');
const cors = require('cors');
const db = require('../src/config/db');
const { errorHandler } = require('../src/middleware/errorHandler');
const { createMetricsRouter } = require('../src/routes/metrics');
const portalApp = require('../src/app');

async function main() {
  await db.connect();
  await db.checkConnection();
  const app = express();
  app.use('/metrics', cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }), createMetricsRouter({ allowLocalhost: true }));
  app.use(portalApp);
  app.use(errorHandler);
  const server = app.listen(44041, 'localhost', () => {
    console.log('Production-backed local portal listening on http://localhost:44041');
    console.log('Local sign-ins, admin changes, and visits affect production data.');
  });
  server.on('error', async (err) => {
    console.error('Local production portal failed:', err.message);
    await db.disconnect();
    process.exitCode = 1;
  });
}

main().catch((err) => {
  console.error('Could not start the local production portal:', err.name);
  process.exitCode = 1;
});
