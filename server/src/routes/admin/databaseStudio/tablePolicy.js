// Defines Database Studio table protections and masks sensitive audit fields.
//
// Pure helpers for the Admin "Database Studio" (Audit Issue #3).
// Kept free of DB access so they can be unit-tested (see server/tests/dbStudioGuard.test.js).
import crypto from 'crypto';
import { encrypt, decrypt } from '../../../utils/cryptoVault.js';
import { fail } from '../../../utils/httpError.js';

export const REDACTED = '[REDACTED]';
export const DECRYPT_FAILED_MARKER = '[ENCRYPTED PHI - INTEGRITY VERIFICATION FAILED]';

// Tables DB Studio may display but never modify. AUDIT_LOGS / PHI_ACCESS_LOGS are the
// statutory ledgers; INVENTORY_LOGS is the immutable stock-movement trail. The policy
// table uses its dedicated validator, revision check and audit path.
export const READ_ONLY_TABLES = [
  'REVOKED_SESSIONS', 'AUDIT_LOGS', 'PHI_ACCESS_LOGS', 'INVENTORY_LOGS', 'SERVER_POLICY', 'QUEUE_TICKET_COUNTERS', 'SCHEMA_MIGRATIONS',
  'STAFF_ANALYTICS_PERMISSIONS', 'LOCAL_SYNC_LOGS', 'AUDIT_CHAIN_STATE', 'ACCOUNT_IMPORT_BATCHES',
  'RESPONDER_REVIEWERS', 'RESPONDER_QUALIFICATION_SETTINGS', 'RESPONDER_APPLICATIONS',
  'RESPONDER_APPOINTMENTS', 'RESPONDER_QUALIFICATION_EVENTS', 'RESPONDER_EVIDENCE', 'RESPONDER_QUALIFICATION_NOTICES',
];

// Account-security tables: writable from DB Studio ONLY by Super Admins.
// A limited admin holding DATABASE_MANAGE must not be able to mint admin
// accounts (USER_ROLES / USER_ADMIN_PERMISSIONS inserts), flip roles, or
// override any administrator's password (USERS.password_hash) outside the
// guarded User Management endpoints. Reading stays allowed (secrets masked).
export const SECURITY_TABLES = [
  'USERS',
  'ROLES',
  'USER_ROLES',
  'ADMIN_PERMISSIONS',
  'USER_ADMIN_PERMISSIONS',
];

// Columns the application stores as AES-256-GCM ciphertext (enc:v1:...) via cryptoVault.
// Keep in sync with every encrypt() call site in server/src/routes/*.
export const ENCRYPTED_COLUMNS = {
  EMR_RECORDS: ['chief_complaint', 'diagnosis', 'treatment_plan', 'notes'],
  HEALTH_PROFILES: ['allergies', 'chronic_conditions'],
  PRESCRIPTIONS: ['notes', 'clinical_snapshot'],
  PRESCRIPTION_ITEMS: ['instructions', 'structured_details'],
  DENTAL_CHARTS: ['chart_data'],
};

// Account credentials and federation identifiers are masked in Database Studio.
export const SECRET_COLUMNS = {
  USERS: ['password_hash', 'google_subject'],
};

// How to find "whose record is this?" for PHI read-logging when browsing a table.
//   { col }            -> the row itself carries the patient's user_id in `col`
//   { col, via }       -> the row only has a parent key; resolve the patient through `via`
export const PHI_PATIENT_SOURCE = {
  USERS: { col: 'user_id' },
  STUDENT_PROFILES: { col: 'user_id' },
  FACULTY_PROFILES: { col: 'user_id' },
  HEALTH_PROFILES: { col: 'user_id' },
  CONSENT_RECORDS: { col: 'user_id' },
  MEDICAL_CLEARANCES: { col: 'user_id' },
  EMERGENCY_ALERTS: { col: 'user_id' },
  APPOINTMENTS: { col: 'patient_user_id' },
  QUEUE: { col: 'patient_user_id' },
  EMR_RECORDS: { col: 'patient_user_id' },
  DENTAL_CHARTS: { col: 'patient_user_id' },
  PRESCRIPTIONS: { col: 'patient_user_id' },
  VITAL_SIGNS: { col: 'emr_id', via: { table: 'EMR_RECORDS', key: 'emr_id', patient: 'patient_user_id' } },
  EMR_ATTACHMENTS: { col: 'emr_id', via: { table: 'EMR_RECORDS', key: 'emr_id', patient: 'patient_user_id' } },
  PRESCRIPTION_ITEMS: {
    col: 'prescription_id',
    via: { table: 'PRESCRIPTIONS', key: 'prescription_id', patient: 'patient_user_id' },
  },
};

const BCRYPT_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const CIPHERTEXT_RE = /^enc:v[12]:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/;

// Check whether Database Studio treats the table as read-only.
export const isReadOnlyTable = (table) => READ_ONLY_TABLES.includes(table.toUpperCase());
// Check whether table writes require the account-security permission gate.
export const isSecurityTable = (table) => SECURITY_TABLES.includes(table.toUpperCase());
// Check whether a column contains encrypted clinical data.
export const isEncryptedCol = (table, col) => (ENCRYPTED_COLUMNS[table.toUpperCase()] || []).includes(col);
// Check whether a column's contents must be redacted.
export const isSecretCol = (table, col) => (SECRET_COLUMNS[table.toUpperCase()] || []).includes(col);
// Find the patient ownership rule used to audit protected reads from a table.
export const phiPatientSource = (table) => PHI_PATIENT_SOURCE[table.toUpperCase()] || null;

// Explain the table's read-only status or point to the dedicated editor.
export function readOnlyMessage(table) {
  if (table.toUpperCase().startsWith('RESPONDER_')) return 'Use Responder qualifications to manage this reviewed workflow.';
  if (table.toUpperCase() === 'SERVER_POLICY') return 'Use the Server Policy editor to change server policy.';
  if (table.toUpperCase() === 'QUEUE_TICKET_COUNTERS') return 'Queue ticket counters are managed by clinic intake.';
  if (table.toUpperCase() === 'SCHEMA_MIGRATIONS') return 'The migration ledger is managed by the migration runner.';
  if (table.toUpperCase() === 'STAFF_ANALYTICS_PERMISSIONS') return 'Use User Management to change staff analytics permissions.';
  return `Statutory compliance violation: ${table} is an append-only ledger and cannot be modified from DB Studio.`;
}

// Explain the restrictions for modifying an account-security table.
export function securityTableMessage(table) {
  return `${table} is an account-security table. Only a Super Admin can modify it from Database Studio — use User Management instead.`;
}


// Validate the ciphertext envelope and confirm the vault can decrypt it.
export function isValidCiphertext(value) {
  return typeof value === 'string' && CIPHERTEXT_RE.test(value) && decrypt(value) !== DECRYPT_FAILED_MARKER;
}

// Makes any DB value comparable / loggable as a plain string (or null).
export function normalizeValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v)) return v.toString('hex');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

// Secrets are shown as [REDACTED]. Encrypted columns are already ciphertext in the DB.
export function maskRowForDisplay(table, row) {
  const out = { ...row };
  for (const col of SECRET_COLUMNS[table.toUpperCase()] || []) {
    if (out[col] !== null && out[col] !== undefined) out[col] = REDACTED;
  }
  return out;
}

// ─── Audit fingerprints ──────────────────────────────────────────────────────
// Protected values are never written to AUDIT_LOGS. Instead we log a keyed HMAC
// fingerprint of the PLAINTEXT (ciphertext can't be used: GCM uses a random IV, so the
// same plaintext encrypts differently every time). Reviewers can then see that a field
// changed, and whether two entries hold the same value, without learning the value.
// The key is domain-separated from the encryption key; set AUDIT_FINGERPRINT_KEY to
// override it.
let fingerprintKey = null;
// Derive and cache the HMAC key used for audit fingerprints.
function getFingerprintKey() {
  if (!fingerprintKey) {
    const base = process.env.AUDIT_FINGERPRINT_KEY || process.env.ENCRYPTION_KEY;
    if (!base) throw new Error('[dbStudioGuard] ENCRYPTION_KEY (or AUDIT_FINGERPRINT_KEY) is not set.');
    fingerprintKey = crypto.createHmac('sha256', base).update('db-studio-audit-fingerprint-v1').digest();
  }
  return fingerprintKey;
}

// Produce a short keyed fingerprint for comparing protected values in audit entries.
export function fingerprint(plain) {
  return crypto.createHmac('sha256', getFingerprintKey()).update(String(plain)).digest('hex').slice(0, 16);
}

// Value as written to AUDIT_LOGS: never plaintext PHI, ciphertext, or raw hashes.
export function auditSafe(table, col, value) {
  if (isEncryptedCol(table, col) || isSecretCol(table, col)) {
    if (value === null || value === undefined || value === '') return null;
    const plain = isEncryptedCol(table, col) ? decrypt(value) : String(value);
    if (plain === DECRYPT_FAILED_MARKER) return '[PROTECTED unreadable]';
    return `[PROTECTED fp:${fingerprint(plain)}]`;
  }
  const v = normalizeValue(value);
  return typeof v === 'string' && v.length > 500 ? `${v.slice(0, 500)}…` : v;
}

// ─── Request validation ──────────────────────────────────────────────────────
// Reject request keys that are absent from the verified column list.
export function assertKnownColumns(keys, names) {
  // Identify fields absent from the verified column set.
  const unknown = keys.filter((k) => !names.has(k));
  if (unknown.length > 0) throw fail(`Unknown column(s): ${unknown.join(', ')}`);
}

// The key must be exactly the table's primary-key columns, so a request can never
// match (and change) more than one row.
export function assertPrimaryKey(primaryKey, pk) {
  if (pk.length === 0) throw fail('This table has no primary key; row edits are not allowed.');
  const keys = Object.keys(primaryKey);
  if (keys.length !== pk.length || !pk.every(/* Check that the submitted key contains all primary key columns. */ (c) => keys.includes(c))) {
    throw fail(`primaryKey must contain exactly: ${pk.join(', ')}`);
  }
}

// Returns the values that will actually be written.
//  - plaintext for an encrypted column is encrypted here (never stored as plaintext)
//  - ciphertext must be well-formed and pass GCM authentication
//  - password_hash must be a bcrypt hash; the masked placeholder is ignored
export function protectValues(table, values) {
  const out = {};
  for (const [col, val] of Object.entries(values)) {
    if (isSecretCol(table, col)) {
      if (val === REDACTED) continue;
      if (col === 'google_subject') {
        if (val === null) continue;
        throw fail('Google accounts are linked during verified sign-in.');
      }
      if (typeof val !== 'string' || !BCRYPT_RE.test(val)) {
        throw fail(`${table}.${col} only accepts a bcrypt hash. Use User Management to reset passwords.`);
      }
      out[col] = val;
    } else if (isEncryptedCol(table, col)) {
      if (val === null || val === '') {
        out[col] = val;
      } else if (typeof val === 'string' && /^enc:v[12]:/.test(val)) {
        if (!isValidCiphertext(val)) throw fail(`${table}.${col} contains malformed or tampered ciphertext.`);
        out[col] = val;
      } else {
        out[col] = encrypt(typeof val === 'object' ? JSON.stringify(val) : val);
      }
    } else {
      out[col] = val;
    }
  }
  return out;
}

// ─── Offline-sync / retention rules ──────────────────────────────────────────
// Tables with a `deleted_at` tombstone are soft-deleted so (a) clinical records keep
// their retention trail and (b) the deletion propagates to offline Electron clients.
export function planDelete(names) {
  return names.has('deleted_at') ? 'soft' : 'hard';
}

// Sync tables carry a `version` used for conflict detection. Any admin edit must bump it,
// unless the admin is explicitly setting `version` themselves.
export function shouldBumpVersion(names, writeData) {
  return names.has('version') && !Object.prototype.hasOwnProperty.call(writeData, 'version');
}
