// src/routes/health.js
const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const db = require('../config/db');

const router = express.Router();

// Liveness — process is up
router.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'sastranidhi-oauth', time: new Date().toISOString() });
});

// Readiness — MongoDB is reachable
router.get(
  '/db',
  asyncHandler(async (req, res) => {
    await db.checkConnection();
    res.json({ status: 'ok', db: 'connected' });
  })
);

module.exports = router;
