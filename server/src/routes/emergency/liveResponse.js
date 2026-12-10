import { randomUUID } from 'node:crypto';
import { authenticateToken } from '../../auth/middleware.js';
import { pool } from '../../db/pool.js';
import { getResponderAudience, resolveResponderAccess } from '../../emergency/responderAccess.js';
import { canShareLiveResponseLocation, canViewLiveResponseMap } from '../../emergency/liveResponseAccess.js';
import { requirePrivacyConsent } from '../../middleware/consent.js';
import { decrypt } from '../../utils/cryptoVault.js';
import { logPhiAccess } from '../../utils/phiLogger.js';

const ACTIVE = "'triggered', 'acknowledged', 'dispatched'";
const LOCATION_TTL_MS = 60_000;
const MAX_ACCURACY_METERS = 100_000;

function readLocation(body) {
  const { latitude, longitude, accuracy, sequence } = body ?? {};
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      !Number.isFinite(accuracy) || accuracy < 0 || accuracy > MAX_ACCURACY_METERS ||
      !Number.isSafeInteger(sequence) || sequence < 1) return null;
  return { latitude, longitude, accuracy, sequence };
}

function requireAccess(policy) {
  return async (req, res, next) => {
    const access = await resolveResponderAccess(req.user.user_id);
    if (!policy(req.user, access)) return res.status(403).json({ error: 'Live response access is forbidden.' });
    next();
  };
}

const requireMapAccess = requireAccess(canViewLiveResponseMap);
const requireSharingAccess = requireAccess(canShareLiveResponseLocation);

async function isActiveIncident(alertId, responderId) {
  const [[alert]] = await pool.query(
    `SELECT alert_id FROM EMERGENCY_ALERTS
       WHERE alert_id = ? AND user_id <> ? AND status IN (${ACTIVE})`,
    [alertId, responderId],
  );
  return Boolean(alert);
}

export function registerLiveResponseRoutes(router) {
  // This API process holds one short-lived share per responder. No location history is stored.
  const shares = new Map();

  function remove(share) {
    clearTimeout(share.timer);
    if (shares.get(share.userId) === share) shares.delete(share.userId);
  }

  function renew(share) {
    clearTimeout(share.timer);
    share.expiresAt = Date.now() + LOCATION_TTL_MS;
    share.timer = setTimeout(() => remove(share), LOCATION_TTL_MS).unref();
  }

  function ownedShare(req) {
    const share = shares.get(req.user.user_id);
    if (share?.id === req.params.shareId && share.jti === req.user.jti &&
        share.expiresAt > Date.now()) return share;
    return null;
  }

  router.use('/live-response', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/live-response', authenticateToken, requireMapAccess, requirePrivacyConsent, async (req, res) => {
    const [rows] = await pool.query(
      `SELECT a.alert_id AS id, a.latitude, a.longitude, a.location_label AS address, a.status,
              u.first_name, u.last_name, sp.student_no, hp.blood_type, hp.allergies
         FROM EMERGENCY_ALERTS a
         JOIN USERS u ON u.user_id = a.user_id
         LEFT JOIN STUDENT_PROFILES sp ON sp.user_id = a.user_id
         LEFT JOIN HEALTH_PROFILES hp ON hp.user_id = a.user_id AND hp.deleted_at IS NULL
         WHERE a.status IN (${ACTIVE}) ORDER BY a.alert_id DESC`,
    );
    const incidents = rows.map(({ first_name, last_name, student_no, blood_type, allergies, ...incident }) => ({
      ...incident,
      patient: {
        name: [first_name, last_name].filter(Boolean).join(' '),
        studentNo: student_no,
        bloodType: blood_type,
        allergies: decrypt(allergies),
      },
    }));
    if (incidents.length) {
      await logPhiAccess({
        viewerUserId: req.user.user_id,
        table: 'EMERGENCY_ALERTS',
        recordId: 0,
        purpose: 'Emergency Response Map',
        ipAddress: req.ip,
      });
    }
    const active = new Set(incidents.map(incident => incident.id));
    const candidates = [...shares.values()].filter(share => share.location && active.has(share.alertId));
    if (!candidates.length) return res.json({ incidents, responders: [], asOf: Date.now() });

    const [audience, [accounts], [revoked]] = await Promise.all([
      getResponderAudience({ appointmentsOnly: true }),
      pool.query(
        `SELECT user_id, first_name, last_name, session_version FROM USERS
           WHERE user_id IN (?) AND is_active = 1 AND deleted_at IS NULL`,
        [candidates.map(share => share.userId)],
      ),
      pool.query('SELECT jti FROM REVOKED_SESSIONS WHERE jti IN (?)', [candidates.map(share => share.jti)]),
    ]);
    const eligible = new Set(audience.map(({ userId }) => userId));
    const accountById = new Map(accounts.map(account => [account.user_id, account]));
    const revokedSessions = new Set(revoked.map(({ jti }) => jti));
    const now = Date.now();
    const responders = [];
    for (const share of candidates) {
      const account = accountById.get(share.userId);
      if (shares.get(share.userId) !== share) continue;
      if (!eligible.has(share.userId) || account?.session_version !== share.sessionVersion ||
          revokedSessions.has(share.jti) || share.sessionExpiresAt <= now || share.expiresAt <= now) {
        remove(share);
        continue;
      }
      const { latitude, longitude, accuracy, updatedAt } = share.location;
      responders.push({
        id: share.userId, alertId: share.alertId,
        name: [account.first_name, account.last_name].filter(Boolean).join(' '),
        latitude, longitude, accuracy, updatedAt,
      });
    }
    res.json({ incidents, responders, asOf: now });
  });

  router.post('/live-response/shares', authenticateToken, requireSharingAccess, requirePrivacyConsent, async (req, res) => {
    const alertId = req.body?.alertId;
    if (!Number.isSafeInteger(alertId) || alertId < 1) return res.status(400).json({ error: 'Invalid alert ID.' });
    const { user_id: userId, jti, session_version: sessionVersion, exp } = req.user;
    if (!await isActiveIncident(alertId, userId)) return res.status(409).json({ error: 'This incident is no longer available for sharing.' });

    const previous = shares.get(userId);
    if (previous) remove(previous);
    const share = { id: randomUUID(), alertId, userId, jti, sessionVersion, sessionExpiresAt: exp * 1000 };
    shares.set(userId, share);
    renew(share);
    res.status(201).json({ id: share.id });
  });

  router.put('/live-response/shares/:shareId', authenticateToken, requireSharingAccess, requirePrivacyConsent, async (req, res) => {
    const share = ownedShare(req);
    if (!share) return res.status(410).json({ error: 'Location sharing has ended.' });
    const location = readLocation(req.body);
    if (!location) return res.status(400).json({ error: 'Invalid location update.' });
    if (!await isActiveIncident(share.alertId, share.userId)) {
      remove(share);
      return res.status(409).json({ error: 'This incident is no longer available for sharing.' });
    }
    if (ownedShare(req) !== share) return res.status(410).json({ error: 'Location sharing has ended.' });
    if (location.sequence > (share.location?.sequence ?? 0)) {
      share.location = { ...location, updatedAt: Date.now() };
      renew(share);
    }
    res.sendStatus(204);
  });

  // Allow cleanup after the responder's qualification or consent changes.
  router.delete('/live-response/shares/:shareId', authenticateToken, (req, res) => {
    const share = ownedShare(req);
    if (share) remove(share);
    res.sendStatus(204);
  });

  router.use('/live-response', (_error, _req, res, _next) => {
    res.status(503).json({ error: 'Live response is temporarily unavailable.' });
  });
}
