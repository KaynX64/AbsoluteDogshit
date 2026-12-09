import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword } from '../../auth/passwordHash.js';
import { pool } from '../../db/pool.js';
import { inTransaction } from '../../db/transaction.js';
import { resolveAdminPermissions } from '../../middleware/rbac.js';
import { logAuditBatch } from '../../utils/auditLogger.js';
import { fail } from '../../utils/httpError.js';
import { JWT_SECRET } from '../../utils/secrets.js';
import { checkInitialPassword, insertNewAccount } from './createAccount.js';
import { lockAdminPermissions } from './permissions.js';
import { readAccountImport } from './accountImportInput.js';
import { writeHealthProfile } from './healthProfile.js';
import contract from './importContract.json' with { type: 'json' };

const uniqueFields = [
  ['USERS', 'email'], ['STUDENT_PROFILES', 'student_no'], ['FACULTY_PROFILES', 'faculty_no'],
  ['NON_TEACHING_PROFILES', 'employee_no'], ['STAFF_PROFILES', 'admin_no'],
];
const identityQuerySize = 1000;
export const accountImportBatchId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function requireAccountImportAccess(permissions) {
  if (!permissions.isSuper && !['DATABASE_MANAGE', 'USERS_MANAGE'].every(code => permissions.codes.includes(code))) {
    throw fail('Import requires Database Studio and account management access.', 403);
  }
}

function signPreview(actorId, batchId, file, defaults) {
  return createHmac('sha256', JWT_SECRET)
    .update(JSON.stringify(['account-import', String(actorId), batchId, defaults]))
    .update(file).digest('hex');
}

function checkAdminRows(permissions, rows) {
  if (!permissions.isSuper && rows.some(row => row.account?.role_code === 'ADMIN')) {
    throw fail('Only a Super Admin can import administrator accounts.', 403);
  }
}

async function validateRows(connection, rows) {
  const roleCodes = [...new Set(rows.map(row => row.account?.role_code).filter(Boolean))];
  const [roles] = roleCodes.length
    ? await connection.query('SELECT role_id, code FROM ROLES WHERE code IN (?)', [roleCodes])
    : [[]];
  const roleIds = new Map(roles.map(role => [role.code, role.role_id]));
  const byLine = new Map(rows.map(row => [row.line, row]));
  for (const row of rows) {
    if (row.account && !row.errors.length && !roleIds.has(row.account.role_code)) {
      row.errors.push('This role is unavailable.');
    }
  }
  for (const [table, field] of uniqueFields) {
    const entries = rows.flatMap(row => {
      const value = field === 'email' ? row.account?.email : row.profile?.values[field];
      return value && [...value].length <= (field === 'email' ? 255 : 50) ? [{ line: row.line, value }] : [];
    });
    const firstByKey = new Map();
    const duplicateMessage = `${field} appears more than once in this file.`;
    for (let offset = 0; offset < entries.length; offset += identityQuerySize) {
      // Strip trailing space weights for the PAD SPACE collation used by the account tables.
      // Keep the first row for each key across SQL queries to flag duplicates throughout the file.
      const [checked] = await connection.query(
        `SELECT incoming.line_number AS line,
                REGEXP_REPLACE(
                  HEX(WEIGHT_STRING(CONVERT(incoming.identifier USING utf8mb4) COLLATE utf8mb4_unicode_ci)),
                  CONCAT('(', HEX(WEIGHT_STRING(_utf8mb4' ' COLLATE utf8mb4_unicode_ci)), ')+$'), ''
                ) AS identity_key,
                existing.user_id IS NOT NULL AS occupied
           FROM JSON_TABLE(?, '$[*]' COLUMNS (line_number BIGINT UNSIGNED PATH '$.line', identifier VARCHAR(255) PATH '$.value')) incoming
           LEFT JOIN ?? existing ON existing.?? = CONVERT(incoming.identifier USING utf8mb4) COLLATE utf8mb4_unicode_ci`,
        [JSON.stringify(entries.slice(offset, offset + identityQuerySize)), table, field],
      );
      for (const { line, identity_key, occupied } of checked) {
        const row = byLine.get(Number(line));
        const first = firstByKey.get(identity_key);
        if (first) {
          if (!first.errors.includes(duplicateMessage)) first.errors.push(duplicateMessage);
          row.errors.push(duplicateMessage);
        } else {
          firstByKey.set(identity_key, row);
        }
        if (occupied) row.errors.push(`${field} already belongs to an existing or archived account.`);
      }
    }
  }
  return roleIds;
}

function visibleRows(rows) {
  return rows.map(({ line, account, profile, healthProfile, errors }) => ({
    line, errors, account: account ? {
      firstName: account.first_name, lastName: account.last_name, email: account.email,
      role: account.role_code, active: account.is_active, profile: profile?.values,
      hasHealthProfile: Boolean(healthProfile),
      ...(healthProfile ? { healthProfile } : {}),
    } : null,
  }));
}

function rejectInvalid(rows) {
  if (rows.some(row => row.errors.length)) {
    throw Object.assign(fail('Correct the marked rows and preview the CSV again.', 409), { rows: visibleRows(rows) });
  }
}

async function previousBatch(connection, actorId, batchId, previewToken) {
  const [[receipt]] = await connection.query(
    'SELECT preview_token, account_count, undone_at FROM ACCOUNT_IMPORT_BATCHES WHERE actor_id = ? AND batch_id = ?',
    [actorId, batchId],
  );
  if (!receipt) return null;
  if (receipt.preview_token !== previewToken) throw fail('This batch was already used for a different preview.', 409);
  if (receipt.undone_at) throw fail('This import has already been undone.', 409);
  return { count: receipt.account_count, replayed: true };
}

export async function previewAccountImport({ actorId, file, defaults: rawDefaults }) {
  const { rows, defaults } = readAccountImport(file, rawDefaults);
  checkAdminRows(await resolveAdminPermissions(actorId), rows);
  await validateRows(pool, rows);
  const batchId = randomUUID();
  return {
    rows: visibleRows(rows),
    ...(rows.every(row => !row.errors.length) ? { batchId, previewToken: signPreview(actorId, batchId, file, defaults) } : {}),
  };
}

async function makeCredentials(rows) {
  const generated = new Set();
  const credentials = [];
  for (const { account } of rows) {
    let password = account.email;
    if (!contract.patientRoles.includes(account.role_code)) {
      do { password = randomBytes(24).toString('base64url'); }
      while (generated.has(password) || !checkInitialPassword(password, account).isValid);
      generated.add(password);
    }
    credentials.push({ password, passwordHash: await hashPassword(password) });
  }
  return credentials;
}

export async function commitAccountImport({ actorId, ipAddress, file, fileName, defaults: rawDefaults, batchId, previewToken }) {
  if (typeof batchId !== 'string' || !accountImportBatchId.test(batchId) ||
      typeof previewToken !== 'string' || !/^[0-9a-f]{64}$/.test(previewToken)) {
    throw fail('Preview the CSV before importing.');
  }
  const { rows, defaults } = readAccountImport(file, rawDefaults);
  const expected = signPreview(actorId, batchId, file, defaults);
  if (!timingSafeEqual(Buffer.from(previewToken, 'hex'), Buffer.from(expected, 'hex'))) {
    throw fail('The CSV or defaults changed. Preview the batch again.', 409);
  }
  checkAdminRows(await resolveAdminPermissions(actorId), rows);
  const previous = await previousBatch(pool, actorId, batchId, previewToken);
  if (previous) return previous;

  await validateRows(pool, rows);
  if (rows.some(row => row.errors.length)) {
    const replay = await previousBatch(pool, actorId, batchId, previewToken);
    if (replay) return replay;
    rejectInvalid(rows);
  }
  const credentials = await makeCredentials(rows);
  const receiptFileName = Array.from(fileName?.trim() || '').slice(0, 255).join('') || null;

  return inTransaction(async connection => {
    const caller = await lockAdminPermissions(connection, actorId);
    requireAccountImportAccess(caller);
    checkAdminRows(caller, rows);

    // A competing confirmation waits on this key. The receipt rolls back with the accounts.
    try {
      await connection.query(
        'INSERT INTO ACCOUNT_IMPORT_BATCHES (actor_id, batch_id, preview_token, account_count, file_name) VALUES (?, ?, ?, ?, ?)',
        [actorId, batchId, previewToken, rows.length, receiptFileName],
      );
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        const replay = await previousBatch(connection, actorId, batchId, previewToken);
        if (replay) return replay;
      }
      throw error;
    }

    const roleIds = await validateRows(connection, rows);
    rejectInvalid(rows);
    const audit = [];
    const handoff = [];
    for (const [index, row] of rows.entries()) {
      const { account, profile, healthProfile } = row;
      const { password, passwordHash } = credentials[index];
      let userId;
      try {
        userId = await insertNewAccount(connection, account, roleIds.get(account.role_code), passwordHash, profile);
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        row.errors.push('An email or account identifier was claimed while importing.');
        rejectInvalid(rows);
      }
      audit.push({
        userId: actorId, action: 'CREATE', table: 'USERS', recordId: userId, ipAddress,
        newValue: { operation: 'ADMIN_IMPORT_USER_ACCOUNT', batch_id: batchId, role_code: account.role_code, is_active: account.is_active },
      });
      if (healthProfile) {
        const { profileId } = await writeHealthProfile(connection, userId, healthProfile);
        audit.push({
          userId: actorId, action: 'CREATE', table: 'HEALTH_PROFILES', recordId: profileId, ipAddress,
          newValue: {
            operation: 'ADMIN_IMPORT_HEALTH_PROFILE', batch_id: batchId, patient_user_id: userId,
            fields: Object.keys(healthProfile),
          },
        });
      }
      handoff.push({ email: account.email, password });
    }
    await logAuditBatch(connection, audit);
    return { count: handoff.length, replayed: false, credentials: handoff };
  }, { readCommitted: true });
}
