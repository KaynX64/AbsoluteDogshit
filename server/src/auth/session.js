import { pool } from '../db/pool.js';

// Authenticate the signed role set against this account's current roles and credentials.
// Versionless sessions issued before migration 022 must sign in again.
export async function isSessionAccountActive(user) {
  if (!user.jti || !Number.isSafeInteger(user.session_version) || !user.roles?.length) return false;
  const [[account]] = await pool.query(
    `SELECT is_active, deleted_at FROM USERS u
     WHERE user_id = ? AND session_version = ?
       AND NOT EXISTS (SELECT 1 FROM REVOKED_SESSIONS WHERE jti = ?)
       AND (SELECT COUNT(DISTINCT r.code) FROM USER_ROLES ur JOIN ROLES r ON r.role_id = ur.role_id
            WHERE ur.user_id = u.user_id AND r.code IN (?)) = ?`,
    [user.user_id, user.session_version, user.jti, user.roles, user.roles.length],
  );
  return Boolean(account?.is_active && !account.deleted_at);
}
