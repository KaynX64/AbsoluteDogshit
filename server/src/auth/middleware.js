// Authenticates HTTP requests and checks token revocation and active account status.

import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../utils/secrets.js';
import { isSessionAccountActive } from './session.js';
import { sessionAuthenticationAllowed } from './loginPolicy.js';

// ─────────────────────────────────────────────────────────────────────────
// TOKEN MIDDLEWARE
// ─────────────────────────────────────────────────────────────────────────
// Verify a bearer session, its current roles, and durable revocation status before protected HTTP handling.
export function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  // ── SEC-06 Remediation ──
  // Bearer tokens are accepted ONLY from the Authorization header. The
  // previous `|| req.query.token` fallback leaked long-lived (24h) JWTs into
  // browser histories, bookmarks, proxy/load-balancer access logs, and
  // Referer headers. Browser-initiated file downloads use the dedicated
  // single-use, 60-second download tokens issued by
  // issueAttachmentDownloadToken() in attachmentTokens.js instead of the primary JWT.
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required.' });
  }

  // Check the verified session for revocation and attach the active user to the request.
  jwt.verify(token, JWT_SECRET, async (err, user) => {
    if (err) return res.status(403).json({ error: 'Token expired or invalid.' });
    if (!sessionAuthenticationAllowed(user)) {
      return res.status(401).json({ error: 'TOKEN_REVOKED', message: 'Session is no longer valid. Please sign in again.' });
    }

    if (res.destroyed) return;
    try {
      const active = await isSessionAccountActive(user);
      if (res.destroyed) return;
      if (!active) {
        return res.status(401).json({
          error: 'TOKEN_REVOKED',
          message: 'Session is no longer valid. Please sign in again.',
        });
      }
    } catch (accountErr) {
      console.error('[Account Status Check Error]:', accountErr.message);
      if (!res.destroyed) res.status(503).json({ error: 'Account status could not be verified.' });
      return;
    }

    req.user = user;
    req.token = token;
    next();
  });
}
