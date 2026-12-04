// Revokes the current session in MySQL, disconnects its sockets, and records logout.

import { pool } from '../db/pool.js';
import { inTransaction } from '../db/transaction.js';
import { disconnectSessionSockets } from '../realtime/presence.js';
import { logAudit } from '../utils/auditLogger.js';
import { removePushDevice } from '../emergency/deviceDelivery.js';

// ─────────────────────────────────────────────────────────────────────────
// LOGOUT & SESSION TERMINATION
// ─────────────────────────────────────────────────────────────────────────
// Revoke the current session in MySQL, remove its push registration, and disconnect its sockets.
export async function logoutUser(req, res, io) {
  try {
    const user = req.user;
    await pool.query('INSERT INTO REVOKED_SESSIONS (jti, expires_at) VALUES (?, FROM_UNIXTIME(?)) ON DUPLICATE KEY UPDATE jti = REVOKED_SESSIONS.jti', [user.jti, user.exp]);
    disconnectSessionSockets(io, user);
    await pool.query('DELETE FROM REVOKED_SESSIONS WHERE expires_at <= NOW() LIMIT 500')
      .catch(err => console.warn('[Session expiry cleanup]', err.code || err.name));

    // ── Logout must release the device's FCM token ─────────────────────
    // Optional fcm_token in the body (backward compatible when absent —
    // older clients simply keep their push registration). Deleting the row
    // stops push delivery to a device the user has signed out of; without
    // it a handed-down phone would keep receiving SOS pushes forever.
    let deviceReleased = true;
    try {
      await removePushDevice(pool, user.user_id, req.body ?? {});
    } catch (tokErr) {
      deviceReleased = false;
      console.error('[Logout Token Cleanup Warning]:', tokErr.code ?? tokErr.name);
    }

    // Record session termination to R.A. 10173 Audit Ledger
    try {
      await inTransaction(connection => logAudit(connection, {
        userId: user?.user_id || null,
        action: 'UPDATE',
        table: 'AUTH_SESSIONS',
        recordId: user?.user_id || null,
        oldValue: null,
        newValue: { event: 'USER_LOGOUT_SESSION_TERMINATED', email: user?.email },
        ipAddress: req.ip,
      }));
    } catch (auditErr) {
      console.error('[Logout Audit Warning]:', auditErr.message);
    }

    res.json({ message: 'Session terminated and token invalidated successfully.', deviceReleased });
  } catch (error) {
    console.error('[Logout Error]:', error);
    res.status(500).json({ error: 'Failed to process session logout.' });
  }
}
