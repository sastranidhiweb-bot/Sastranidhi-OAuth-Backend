// src/config/env.js
//
// Loads .env and validates that everything the server needs to boot
// safely is actually present. Fails fast on startup instead of failing
// confusingly later (e.g. mid-request when a JWT secret is undefined).

require('dotenv').config();

const REQUIRED_IN_ALL_ENVS = [
  'PORT',
  'ISSUER',
  'MONGODB_URI',
  'SESSION_SECRET',
];

function requireEnv() {
  const missing = REQUIRED_IN_ALL_ENVS.filter(
    (key) => !process.env[key] && !(key === 'PORT' && process.env.X_ZOHO_CATALYST_LISTEN_PORT)
  );

  if (missing.length > 0) {
    // eslint-disable-next-line no-console
    console.error(
      `[env] Missing required environment variables: ${missing.join(', ')}\n` +
        '[env] Copy .env.example to .env and fill in real values before starting the server.'
    );
    process.exit(1);
  }
}

requireEnv();

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.X_ZOHO_CATALYST_LISTEN_PORT || process.env.PORT, 10),
  issuer: process.env.ISSUER,
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  // The database name is part of the URI (the path after the host).
  mongo: {
    uri: process.env.MONGODB_URI,
    poolMax: parseInt(process.env.MONGODB_POOL_MAX || '10', 10),
  },

  session: {
    secret: process.env.SESSION_SECRET,
    cookieName: process.env.SESSION_COOKIE_NAME || 'sastranidhi.sid',
    cookieDomain: process.env.SESSION_COOKIE_DOMAIN || undefined,
    maxAgeMs: parseInt(process.env.SESSION_MAX_AGE_MS || '1800000', 10),
  },

  jwt: {
    privateKeyPath: process.env.JWT_PRIVATE_KEY_PATH || './keys/private.pem',
    publicKeyPath: process.env.JWT_PUBLIC_KEY_PATH || './keys/public.pem',
    keyId: process.env.JWT_KEY_ID || 'sastranidhi-key-1',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  },

  security: {
    bcryptSaltRounds: parseInt(process.env.BCRYPT_SALT_ROUNDS || '12', 10),
    rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
    rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '1000', 10),
    authRateLimitMax: parseInt(process.env.AUTH_RATE_LIMIT_MAX || '1000', 10),
  },

  // Optional -- a provider's strategy is only registered (see
  // config/passport.js) if its clientId is actually set. The server boots
  // fine with none of these configured; /auth/google and /auth/microsoft
  // simply won't exist until they are.
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || null,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || null,
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || null,
  },
  microsoft: {
    clientId: process.env.MICROSOFT_CLIENT_ID || null,
    clientSecret: process.env.MICROSOFT_CLIENT_SECRET || null,
    callbackUrl: process.env.MICROSOFT_CALLBACK_URL || null,
    tenant: process.env.MICROSOFT_TENANT || 'common',
  },

  mfa: {
    issuerName: process.env.MFA_ISSUER_NAME || 'Sastranidhi',
    challengeExpiresInSeconds: parseInt(process.env.MFA_CHALLENGE_EXPIRES_IN_SECONDS || '300', 10),
  },

  // The portal (React app) that now owns the user-facing login/signup
  // experience. /oauth/authorize redirects here (not to the built-in
  // /auth/login-page form) when a request arrives with no valid session.
  // Also the one extra origin (beyond a relative "/..." path) that
  // returnTo values are allowed to point at — see utils/returnTo.js.
  frontendBaseUrl: process.env.FRONTEND_BASE_URL || 'http://localhost:5173',

  // Extra origins (besides frontendBaseUrl) that returnTo may send the
  // browser to after login, e.g. the Academy SSO bridge
  // (https://sso.sastranidhi.org). Exact origins only, comma-separated.
  returnToAllowedOrigins: (process.env.RETURN_TO_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  // Public endpoint supplying the homepage's Śāstra, course and publication totals.
  svadhyayaStatsUrl:
    process.env.SVADHYAYA_STATS_URL || 'https://svadhya.development.catalystappsail.in/api/stats',

  // Optional -- the cookie the Academy (TrainerCentral) SSO bridge reads;
  // see services/academySsoCookie.js. Nothing is set while the secret is empty.
  academySso: {
    jwtSecret: process.env.ACADEMY_SSO_JWT_SECRET || null,
    cookieName: process.env.ACADEMY_SSO_COOKIE_NAME || 'token',
    cookieDomain: process.env.ACADEMY_SSO_COOKIE_DOMAIN || null,
    // 'lax' (default, correct once login runs on a sastranidhi.org host) or 'none' (temporary, only while
    // the auth server and website are on different sites). 'none' forces Secure.
    cookieSameSite: (process.env.ACADEMY_SSO_COOKIE_SAMESITE || 'lax').toLowerCase(),
  },

  // Optional -- if EMAIL_TRANSPORT is unset or 'console', verification
  // codes and reset links are logged instead of sent (see
  // services/emailService.js). Set to 'smtp' + the SMTP_* vars for a real
  // deployment. Never commit real SMTP credentials.
  email: {
    transport: process.env.EMAIL_TRANSPORT || 'console',
    from: process.env.EMAIL_FROM || 'Sastranidhi <no-reply@sastranidhi.org>',
    smtp: {
      host: process.env.SMTP_HOST || null,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      user: process.env.SMTP_USER || null,
      password: process.env.SMTP_PASSWORD || null,
    },
  },

  logLevel: process.env.LOG_LEVEL || 'info',
};

module.exports = env;
