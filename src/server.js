// src/server.js
const env = require('./config/env');
const logger = require('./config/logger');
const app = require('./app');
const db = require('./config/db');

let server;

async function start() {
  try {
    await db.connect();
    await db.checkConnection();
    logger.info('MongoDB connection verified');
  } catch (err) {
    logger.error('Failed to connect to MongoDB on startup', { error: err.message });
    process.exit(1);
  }

  server = app.listen(env.port, () => {
    logger.info(`sastranidhi-oauth listening on port ${env.port} [${env.nodeEnv}]`);
  });
}

async function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully...`);

  if (server) {
    server.close(() => logger.info('HTTP server closed'));
  }

  try {
    await db.disconnect();
    logger.info('MongoDB connection closed');
  } catch (err) {
    logger.error('Error closing MongoDB connection', { error: err.message });
  }

  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start();
