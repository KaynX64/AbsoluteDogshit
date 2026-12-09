// Serializes versioned database upgrades and records their progress in the migration ledger.

import { createHash } from 'node:crypto';
import { StartupError } from '../bootstrap/startupError.js';
import foundation from './migrations/001-foundation.js';
import clinicalDocuments from './migrations/002-clinical-documents.js';
import responders from './migrations/003-qualified-responders.js';
import appointmentDayIndex from './migrations/004-appointment-day-index.js';
import pharmacyActivityIndexes from './migrations/005-pharmacy-activity-indexes.js';
import incidentRecordsPermission from './migrations/006-incident-records-permission.js';
import analyticsScopes from './migrations/007-analytics-scopes.js';
import staffAnalyticsPermissions from './migrations/008-staff-analytics-permissions.js';

import pdfRetry from './migrations/009-pdf-retry.js';

import terminalPermission from './migrations/010-terminal-permission.js';

import replayOutcomes from './migrations/011-replay-outcomes.js';
import responderDelivery from './migrations/012-responder-delivery.js';
import structuredPrescriptions from './migrations/013-structured-prescriptions.js';
import sosDelivery from './migrations/014-sos-delivery.js';
import responderHistory from './migrations/015-responder-history.js';
import auditChainState, { verifyAuditHead } from './migrations/016-audit-chain-state.js';
import responderQualifications from './migrations/017-responder-qualifications.js';
import appointmentReminderLeadTime from './migrations/018-appointment-reminder-lead-time.js';
import mobileGoogleSignIn from './migrations/019-mobile-google-sign-in.js';

import reviewDemoAccounts from './migrations/020-review-demo-accounts.js';
import removeDemoAccounts from './migrations/021-remove-demo-account-flag.js';

import sessionSecurity from './migrations/022-session-security.js';
import accountImportBatches from './migrations/023-account-import-batches.js';
import accountImportReceiptCount from './migrations/024-account-import-receipt-count.js';
import accountImportHistory from './migrations/025-account-import-history.js';
import staffResponderAssignment from './migrations/026-staff-responder-assignment.js';
import formularyIngredients from './migrations/027-formulary-ingredients.js';

const sharedMigrations = [
  foundation, clinicalDocuments, responders, appointmentDayIndex, pharmacyActivityIndexes,
  incidentRecordsPermission, analyticsScopes, staffAnalyticsPermissions, pdfRetry, terminalPermission,
  replayOutcomes, responderDelivery, structuredPrescriptions, sosDelivery, responderHistory,
  auditChainState, responderQualifications, appointmentReminderLeadTime, mobileGoogleSignIn,
  reviewDemoAccounts, removeDemoAccounts, sessionSecurity,
];
const migrationsBeforeRenumbered = [
  ...sharedMigrations, accountImportBatches, accountImportReceiptCount, accountImportHistory,
];
const renumberedMigrations = [staffResponderAssignment, formularyIngredients];
const migrations = [...migrationsBeforeRenumbered, ...renumberedMigrations];
const requiredTables = [
  'USERS', 'ROLES', 'USER_ROLES', 'STAFF_PROFILES', 'HEALTH_PROFILES', 'EMERGENCY_ALERTS',
  'PRESCRIPTIONS', 'PRESCRIPTION_ITEMS', 'INVENTORY_LOGS', 'MEDICAL_CLEARANCES', 'AUDIT_LOGS', 'APPOINTMENTS',
];

// Verify the base schema and ensure the migration ledger exists.
async function initializeLedger(connection) {
  const [tables] = await connection.query(
    'SELECT UPPER(TABLE_NAME) AS TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND UPPER(TABLE_NAME) IN (?)',
    [[...requiredTables, 'SCHEMA_MIGRATIONS']],
  );
  // Index the inspected database tables by name and storage engine.
  const engines = new Map(tables.map(row => [row.TABLE_NAME, row.ENGINE]));
  // Identify required tables that are missing or lack the expected storage engine.
  const invalid = requiredTables.filter(table => engines.get(table) !== 'InnoDB');
  if (invalid.length) {
    throw new Error('Missing or incompatible base tables: ' + invalid.join(', ') +
      '. Provision an empty database from schema.sql or repair the existing database before migrating.');
  }
  if (engines.has('SCHEMA_MIGRATIONS')) {
    if (engines.get('SCHEMA_MIGRATIONS') !== 'InnoDB') throw new Error('SCHEMA_MIGRATIONS must use InnoDB.');
    return;
  }
  await connection.query(`
    CREATE TABLE SCHEMA_MIGRATIONS (
      version INT UNSIGNED NOT NULL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      context JSON NOT NULL,
      started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      applied_at DATETIME NULL DEFAULT NULL
    ) ENGINE=InnoDB
  `);
}

// Apply a migration's schema and data phases and record its completion.
async function applyMigration(connection, migration, entry) {
  let context;
  if (entry) {
    context = typeof entry.context === 'string' ? JSON.parse(entry.context) : entry.context;
  } else {
    context = await migration.prepare?.(connection) ?? {};
    await connection.query(
      'INSERT INTO SCHEMA_MIGRATIONS (version, name, context) VALUES (?, ?, ?)',
      [migration.version, migration.name, JSON.stringify(context)],
    );
  }

  // DDL can commit implicitly. Keep it outside the transaction that finalizes
  // the migration. Persist the backfill decision before changing the schema.
  await migration.schema(connection);
  await connection.beginTransaction();
  try {
    await migration.data?.(connection, context);
    await connection.query(
      'UPDATE SCHEMA_MIGRATIONS SET applied_at = CURRENT_TIMESTAMP WHERE version = ? AND applied_at IS NULL',
      [migration.version],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

// A production listener starts only after the separate migration job has finished.
export async function verifyMigrations(pool) {
  const [entries] = await pool.query('SELECT version, name, applied_at FROM SCHEMA_MIGRATIONS ORDER BY version');
  if (entries.length !== migrations.length || entries.some((entry, i) =>
    !entry.applied_at || entry.version !== migrations[i].version || entry.name !== migrations[i].name)) {
    throw new StartupError('Verify the migration history and run npm run migrate with the migration account before starting the API.');
  }
  await verifyAuditHead(pool);
}

function validateHistory(entries, expectedMigrations) {
  entries.forEach((entry, index) => {
    const expected = expectedMigrations[index];
    if (!expected || entry.version !== expected.version || entry.name !== expected.name ||
        (!entry.applied_at && index < entries.length - 1)) {
      throw new Error('Unexpected migration history at version ' + entry.version + '.');
    }
  });
}

async function reconcileMigrationHistory(connection, entries) {
  const legacyStaff = entries[sharedMigrations.length];
  if (legacyStaff?.version === 23 && legacyStaff.name === staffResponderAssignment.name) {
    validateHistory(entries, [
      ...sharedMigrations,
      { version: 23, name: staffResponderAssignment.name },
      { version: 24, name: formularyIngredients.name },
    ]);
    // Move both entries in one statement so retries retain their completion state.
    await connection.query(`UPDATE SCHEMA_MIGRATIONS
      SET version = CASE version WHEN 23 THEN 26 WHEN 24 THEN 27 END
      WHERE version IN (23, 24)`);
    for (const entry of entries.slice(sharedMigrations.length)) entry.version += 3;
  }

  // The renumbered entries can already exist while account imports still need upgrading.
  const earlier = entries.filter(entry => entry.version < staffResponderAssignment.version);
  const renumbered = entries.filter(entry => entry.version >= staffResponderAssignment.version);
  validateHistory(earlier, migrationsBeforeRenumbered);
  const sharedHistoryComplete = earlier[sharedMigrations.length - 1]?.applied_at;
  validateHistory(renumbered, sharedHistoryComplete ? renumberedMigrations : []);
  return new Map(entries.map(entry => [entry.version, entry]));
}

// Run pending upgrades in order while holding the database migration lock.
export async function runMigrations(pool) {
  const connection = await pool.getConnection();
  let lockName;
  let locked = false;
  let reusable = true;
  let completed = false;
  try {
    const [[{ databaseName }]] = await connection.query('SELECT DATABASE() AS databaseName');
    if (!databaseName) throw new Error('Select a database before running migrations.');
    lockName = 'valetudo-migrate:' + createHash('sha1').update(databaseName.toLowerCase()).digest('hex');
    reusable = false;
    const [[{ acquired }]] = await connection.query('SELECT GET_LOCK(?, 30) AS acquired', [lockName]);
    locked = acquired === 1;
    reusable = true;
    if (!locked) throw new Error('Could not acquire the database migration lock.');

    await initializeLedger(connection);
    const [entries] = await connection.query(
      'SELECT version, name, context, applied_at FROM SCHEMA_MIGRATIONS ORDER BY version',
    );
    const history = await reconcileMigrationHistory(connection, entries);
    let applied = 0;
    for (const migration of migrations) {
      const entry = history.get(migration.version);
      if (entry?.applied_at) continue;
      try {
        await applyMigration(connection, migration, entry);
        applied += 1;
        console.log('[migrate] Applied ' + migration.version + ' ' + migration.name);
      } catch (cause) {
        throw new StartupError('Migration ' + migration.version + ' (' + migration.name + ') failed.', { cause });
      }
    }
    await verifyAuditHead(connection);
    completed = true;
    return applied;
  } finally {
    if (locked) {
      try {
        const [[{ released }]] = await connection.query('SELECT RELEASE_LOCK(?) AS released', [lockName]);
        reusable = released === 1;
      } catch {
        reusable = false;
      }
    }
    if (reusable && completed) connection.release();
    else connection.destroy();
  }
}
