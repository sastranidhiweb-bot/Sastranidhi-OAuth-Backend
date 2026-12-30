const express = require('express');
const rateLimit = require('express-rate-limit');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const metrics = require('../models/websiteMetricsModel');

const origins = {
  'https://sastranidhi.org': 'sastranidhi',
  'https://www.sastranidhi.org': 'sastranidhi',
  'https://svadhyaya.sastranidhi.org': 'svadhyaya',
  'https://vislesaka.sastranidhi.org': 'vislesaka',
  'https://qna.sastranidhi.org': 'pariprashna',
  'https://pariprashna.sastranidhi.org': 'pariprashna',
};

function createMetricsRouter({ allowLocalhost = false } = {}) {
  const router = express.Router();
  const allowedOrigins = allowLocalhost
    ? { ...origins, 'http://localhost:5173': 'sastranidhi', 'http://127.0.0.1:5173': 'sastranidhi' }
    : origins;
  const hitLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Beacons use neither cookies nor the authenticated API's CORS policy.
  router.post('/hit', hitLimiter, express.urlencoded({ extended: false }), asyncHandler(async (req, res) => {
    const origin = req.get('Origin');
    const source = Object.hasOwn(allowedOrigins, origin) ? allowedOrigins[origin] : null;
    const event = req.body?.event;
    if (!source || !['visit', 'pravacana'].includes(event) ||
        (event === 'pravacana' && source !== 'sastranidhi')) {
      throw new ApiError(400, 'invalid_hit', 'Invalid visit source or event');
    }
    await metrics.recordHit(event === 'pravacana' ? 'pravacana' : source);
    res.set('Cache-Control', 'no-store').status(204).end();
  }));

  router.get('/tracker.js', (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'cross-origin' }).type('application/javascript').send(
      `(function () {
      var hosts = ['sastranidhi.org', 'www.sastranidhi.org', 'svadhyaya.sastranidhi.org', 'vislesaka.sastranidhi.org', 'qna.sastranidhi.org', 'pariprashna.sastranidhi.org'];
      var production = location.protocol === 'https:' && hosts.indexOf(location.hostname) >= 0;
      var local = ${JSON.stringify(allowLocalhost)} && location.protocol === 'http:' && ['localhost', '127.0.0.1'].indexOf(location.hostname) >= 0 && location.port === '5173';
      if (!production && !local) return;
      var endpoint = new URL('/metrics/hit', document.currentScript.src).href;
      fetch(endpoint, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, body: new URLSearchParams({ event: 'visit' }) })
        .then(function () { window.dispatchEvent(new Event('sastranidhi:metrics-updated')); })
        .catch(function (error) { console.error('Unable to record website visit:', error); });
    })();`
    );
  });

  router.get('/', asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await metrics.get());
  }));

  return router;
}

module.exports = createMetricsRouter();
module.exports.createMetricsRouter = createMetricsRouter;
