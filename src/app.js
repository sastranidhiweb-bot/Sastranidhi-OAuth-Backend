// src/app.js
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const passport = require('./config/passport');

const env = require('./config/env');
const logger = require('./config/logger');
const { MongoSessionStore } = require('./config/sessionStore');

const requestLogger = require('./middleware/requestLogger');
const globalRateLimiter = require('./middleware/rateLimiter');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const routes = require('./routes');
const metricsRoutes = require('./routes/metrics');

const app = express();

// Trust the NGINX reverse proxy in front of this service (per infra spec)
// so req.ip / secure cookies behave correctly behind SSL termination.
app.set('trust proxy', 1);

app.use(helmet());

// Public cross-origin beacons and their script need no session or CORS response.
app.use('/metrics', (req, res, next) => {
  if ((req.method === 'POST' && req.path === '/hit') ||
      (req.method === 'GET' && req.path === '/tracker.js')) {
    return metricsRoutes(req, res, next);
  }
  next();
});

// Zoho Catalyst AppSail adds its own CORS headers (configured in the console),
// so the app must not add a second set there: browsers reject duplicates.
// Off on Catalyst unless ENABLE_BACKEND_CORS=true; always on elsewhere.
const onCatalyst = Boolean(process.env.X_ZOHO_CATALYST_LISTEN_PORT);
if (!onCatalyst || process.env.ENABLE_BACKEND_CORS === 'true') {
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow same-origin/non-browser requests (no Origin header) and
        // anything explicitly listed in ALLOWED_ORIGINS.
        if (!origin || env.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        logger.warn('Blocked CORS request', { origin });
        return callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
    })
  );
}

app.use(express.json({ verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/donations/webhook')) req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(requestLogger);
app.use(globalRateLimiter);

// Behind Zoho's load balancer the app can see the request as plain http, and
// express-session then silently refuses to set the Secure session cookie, so
// nobody stays logged in. TLS is always terminated in front of us on Catalyst,
// so treat those requests as https (also available via FORCE_HTTPS_PROXY=true).
if (onCatalyst || process.env.FORCE_HTTPS_PROXY === 'true') {
  app.use((req, res, next) => {
    req.headers['x-forwarded-proto'] = 'https';
    next();
  });
}

// SSO session, stored in MongoDB. This is what makes "silent SSO" possible:
// once a user has an authenticated session here, subsequent /oauth/authorize
// requests from other child apps skip the login screen (module 2).
app.use(
  session({
    store: new MongoSessionStore(),
    name: env.session.cookieName,
    secret: env.session.secret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      domain: env.session.cookieDomain,
      secure: env.nodeEnv === 'production',
      httpOnly: true,
      sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
      maxAge: env.session.maxAgeMs,
    },
  })
);

app.use(passport.initialize());
app.use(passport.session());

app.use('/', routes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
