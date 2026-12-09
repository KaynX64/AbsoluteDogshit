import { pool } from '../../db/pool.js';
import { inTransaction } from '../../db/transaction.js';
import { resolveAdminPermissions } from '../../middleware/rbac.js';
import { fail } from '../../utils/httpError.js';
import { accountImportBatchId, requireAccountImportAccess } from './accountImport.js';
import { archiveAccounts } from './archiveAccounts.js';
import { lockAdminPermissions } from './permissions.js';

const pageSize = 20;
const accountChunkSize = 500;

export async function listAccountImports({ actorId, page: rawPage }) {
  const page = Number(rawPage ?? 1);
  const offset = (page - 1) * pageSize;
  if (!Number.isInteger(page) || !Number.isSafeInteger(offset) || page < 1) throw fail('Invalid history page.');

  const caller = await resolveAdminPermissions(actorId);
  requireAccountImportAccess(caller);
  const [rows] = await pool.query(
    `SELECT CAST(actor_id AS CHAR) AS importerId, batch_id AS batchId, file_name AS fileName,
            account_count AS count, created_at AS createdAt, undone_at AS undoneAt
     FROM ACCOUNT_IMPORT_BATCHES ${caller.isSuper ? '' : 'WHERE actor_id = ?'}
     ORDER BY created_at DESC, actor_id DESC, batch_id DESC LIMIT ? OFFSET ?`,
    caller.isSuper ? [pageSize + 1, offset] : [actorId, pageSize + 1, offset],
  );
  return { batches: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function undoAccountImport({ actorId, importerId, batchId, ipAddress }) {
  if (!/^[1-9][0-9]*$/.test(importerId) || !Number.isSafeInteger(Number(importerId)) ||
      typeof batchId !== 'string' || !accountImportBatchId.test(batchId)) {
    throw fail('Invalid import batch.');
  }

  return inTransaction(async connection => {
    const caller = await lockAdminPermissions(connection, actorId);
    requireAccountImportAccess(caller);
    if (!caller.isSuper && String(actorId) !== importerId) throw fail('Import batch not found.', 404);

    const [[batch]] = await connection.query(
      'SELECT account_count, undone_at FROM ACCOUNT_IMPORT_BATCHES WHERE actor_id = ? AND batch_id = ? FOR UPDATE',
      [importerId, batchId],
    );
    if (!batch) throw fail('Import batch not found.', 404);

    // The import writes this audit entry for each new account in the same transaction as the receipt.
    const [members] = await connection.query(
      `SELECT DISTINCT record_id FROM AUDIT_LOGS
       WHERE user_id = ? AND table_affected = 'USERS' AND action = 'CREATE' AND record_id IS NOT NULL
         AND JSON_UNQUOTE(JSON_EXTRACT(new_value, '$.operation')) = 'ADMIN_IMPORT_USER_ACCOUNT'
         AND JSON_UNQUOTE(JSON_EXTRACT(new_value, '$.batch_id')) = ?
       ORDER BY record_id`, [importerId, batchId],
    );
    const ids = members.map(member => member.record_id);
    if (ids.length !== Number(batch.account_count)) {
      throw fail('The accounts in this batch could not be verified from the import history.', 409);
    }
    if (batch.undone_at) return { replayed: true, userIds: ids };
    if (ids.some(id => String(id) === String(actorId))) throw fail('You cannot archive your own account.', 409);

    const accounts = [];
    for (let offset = 0; offset < ids.length; offset += accountChunkSize) {
      const [rows] = await connection.query(
        'SELECT user_id, is_active FROM USERS WHERE user_id IN (?) AND deleted_at IS NULL ORDER BY user_id FOR UPDATE',
        [ids.slice(offset, offset + accountChunkSize)],
      );
      if (!caller.isSuper && rows.length) {
        const [[admin]] = await connection.query(
          `SELECT ur.user_id FROM USER_ROLES ur JOIN ROLES r ON r.role_id = ur.role_id
           WHERE ur.user_id IN (?) AND r.code = 'ADMIN' LIMIT 1 FOR SHARE`, [rows.map(row => row.user_id)],
        );
        if (admin) throw fail('Only a Super Admin can undo an import that includes administrator accounts.', 403);
      }
      accounts.push(...rows);
    }

    // A Super Admin undoing a batch with administrators remains active outside the batch.
    const userIds = await archiveAccounts(connection, accounts, { actorId, ipAddress, batchId });
    await connection.query('UPDATE ACCOUNT_IMPORT_BATCHES SET undone_at = NOW() WHERE actor_id = ? AND batch_id = ?',
      [importerId, batchId]);
    return { replayed: false, userIds };
  }, { readCommitted: true, retries: 2 });
}
