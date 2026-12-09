import { ensureColumns, ensureEnum } from './schema.js';

export default {
  version: 23,
  name: 'Staff responder assignment at account creation',
  async schema(connection) {
    await ensureColumns(connection, [
      { table: 'USERS', column: 'requires_responder_appointment', type: 'TINYINT(1) NOT NULL DEFAULT 0' },
    ]);
    await ensureEnum(connection, 'RESPONDER_APPLICATIONS', 'source', ['self', 'nomination', 'legacy', 'staff_assignment'], 'self');
  },
  async data(connection) {
    await connection.query(`UPDATE ADMIN_PERMISSIONS
      SET description='Assign responder appointments when creating staff accounts (with Manage user accounts), designate reviewers, manage the reviewed roster, and suspend or revoke appointments.'
      WHERE code='RESPONDERS_MANAGE'`);
  },
};
