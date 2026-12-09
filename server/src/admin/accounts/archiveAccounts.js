import { logAuditBatch } from '../../utils/auditLogger.js';

// The caller locks these accounts and checks its authority before archiving.
export async function archiveAccounts(connection, accounts, { actorId, ipAddress, batchId }) {
  const ids = accounts.map(account => account.user_id);
  for (let offset = 0; offset < ids.length; offset += 500) {
    const chunk = ids.slice(offset, offset + 500);
    await connection.query(
      `UPDATE USERS SET is_active = FALSE, is_qualified_responder = FALSE,
         qualified_responder_since = NULL, qualified_responder_note = NULL,
         deleted_at = NOW(), version = version + 1, session_version = session_version + 1
       WHERE user_id IN (?) AND deleted_at IS NULL`, [chunk],
    );
    await connection.query('DELETE FROM DEVICE_TOKENS WHERE user_id IN (?)', [chunk]);
  }
  await logAuditBatch(connection, accounts.map(account => ({
    userId: actorId, action: 'DELETE', table: 'USERS', recordId: account.user_id, ipAddress,
    oldValue: { is_active: Boolean(account.is_active), deleted_at: null },
    newValue: {
      operation: batchId ? 'ADMIN_UNDO_ACCOUNT_IMPORT' : 'ADMIN_ARCHIVE_USER_ACCOUNT',
      is_active: false, deleted_at: true, ...(batchId ? { batch_id: batchId } : {}),
    },
  })));
  return ids;
}
