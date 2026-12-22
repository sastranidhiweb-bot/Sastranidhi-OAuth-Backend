// src/services/academySsoCookie.js
//
// The "Academy" (Zoho TrainerCentral) is reached through a small SAML
// bridge on its own sastranidhi.org subdomain (sso.sastranidhi.org),
// built and run by Wisethink. That bridge can't use our OAuth flow; it
// reads ONE cookie instead: an HS256-signed JWT, shared across
// .sastranidhi.org, carrying the learner's email and name. This module is
// the only place that cookie is set or cleared.
//
// - Set on every successful login (password, MFA, Google/Microsoft) and
//   refreshed on GET /auth/session, so it lives exactly as long as the SSO
//   session that the website keeps checking.
// - Cleared on logout, with the same Domain and Path, or the browser keeps it.
// - Issued ONLY for verified emails. The bridge trusts the email in this
//   token as the learner's TrainerCentral identity and does no checks of
//   its own, so an unverified email here would let someone sign up with
//   another person's address and open their Academy account.
// - Does nothing at all until ACADEMY_SSO_JWT_SECRET is set, so deploying
//   this code changes nothing until the bridge is ready.
//
// Anyone holding the secret can mint a sign-in for any email, so it lives
// only in this server's settings and the bridge's: never in git, chat or email.

const jwt = require('jsonwebtoken');
const env = require('../config/env');
const logger = require('../config/logger');

function enabled() {
  return Boolean(env.academySso.jwtSecret);
}

function cookieOptions() {
  const sameSite = env.academySso.cookieSameSite === 'none' ? 'none' : 'lax';
  return {
    domain: env.academySso.cookieDomain || undefined,
    path: '/',
    httpOnly: true,
    secure: env.nodeEnv === 'production' || sameSite === 'none',
    // Must be Lax, not Strict: TrainerCentral sends the learner back to the
    // bridge from its own domain, and Strict would drop the cookie on that hop.
    // 'none' is only for testing while this server is not on a sastranidhi.org
    // host (a Lax cookie set by a cross-site request is dropped by browsers).
    sameSite,
  };
}

/** Sets (or refreshes) the Academy cookie for `user`, or clears it if the user may not have one. */
function issue(res, user) {
  if (!enabled()) return;

  if (!user || !user.email || !user.email_verified_at) {
    clear(res);
    return;
  }

  const maxAgeMs = env.session.maxAgeMs;
  try {
    const token = jwt.sign(
      {
        email: user.email,
        firstName: user.first_name || '',
        lastName: user.last_name || '',
      },
      env.academySso.jwtSecret,
      { algorithm: 'HS256', expiresIn: Math.floor(maxAgeMs / 1000) }
    );
    res.cookie(env.academySso.cookieName, token, { ...cookieOptions(), maxAge: maxAgeMs });
  } catch (err) {
    // Never let the Academy cookie break sign-in to the site itself.
    logger.error('[academySsoCookie] could not issue cookie', { error: err.message });
  }
}

/** Expires the Academy cookie. Safe to call when it was never set. */
function clear(res) {
  if (!enabled()) return;
  res.clearCookie(env.academySso.cookieName, cookieOptions());
}

module.exports = { issue, clear };
