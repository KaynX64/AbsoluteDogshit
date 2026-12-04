import { ensureColumns } from './schema.js';

export default {
  version: 22,
  name: 'Durable session revocation and explicit admin grants',
  async schema(connection) {
    await ensureColumns(connection, [{ table: 'USERS', column: 'session_version', type: 'INT NOT NULL DEFAULT 1' }]);
    await connection.query(`CREATE TABLE IF NOT EXISTS REVOKED_SESSIONS (
      jti CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      expires_at DATETIME NOT NULL, INDEX idx_session_expiry (expires_at)
    ) ENGINE=InnoDB`);
  },
  async data(connection) {
    await connection.query(`INSERT INTO USER_ADMIN_PERMISSIONS (user_id, permission_id)
      SELECT ur.user_id, ap.permission_id FROM USER_ROLES ur
      JOIN ROLES r ON r.role_id = ur.role_id AND r.code = 'ADMIN'
      JOIN ADMIN_PERMISSIONS ap ON ap.code = 'SUPER_ADMIN'
      WHERE NOT EXISTS (SELECT 1 FROM USER_ADMIN_PERMISSIONS g WHERE g.user_id = ur.user_id)`);
    await connection.query(`INSERT INTO ADMIN_PERMISSIONS (code, name, description, sort_order)
      VALUES ('CLINICAL_SYNC', 'Clinical workstation sync', 'Cache the active clinic roster for intake.', 61)
      ON DUPLICATE KEY UPDATE code = ADMIN_PERMISSIONS.code`);
  },
};
