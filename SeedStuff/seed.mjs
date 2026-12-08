import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import bcrypt from '../server/node_modules/bcryptjs/index.js';
import dotenv from '../server/node_modules/dotenv/lib/main.js';
import { massiveSeedImport, readMassiveSeedRegistration } from '../server/scripts/massive-seed-identity.js';
import { verifyMigrations } from '../server/src/db/migrate.js';
import { logAudit } from '../server/src/utils/auditLogger.js';
import { evaluatePasswordStrength } from '../server/src/utils/passwordPolicy.js';
import { renderFixtureDocument } from './documents.mjs';
import { prepareRoster, rotatePasswords } from './roster.mjs';

process.chdir(fileURLToPath(new URL('../server/', import.meta.url)));
dotenv.config({ quiet: true });

const loopback = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

async function grantAdminAccess(db, admins) {
  const grants = [
    ['SUPER_ADMIN'], ['USERS_MANAGE', 'RESPONDERS_MANAGE'], ['AUDIT_VIEW', 'TELEMETRY_VIEW', 'TERMINAL_VIEW'],
    ['ANALYTICS_VIEW', 'ANALYTICS_OPERATIONS', 'ANALYTICS_PHARMACY', 'ANALYTICS_HEADCOUNT', 'ANALYTICS_EXPORT'],
    ['CLINICAL_SYNC', 'INCIDENT_RECORDS_VIEW'],
  ];
  for (const [i, admin] of admins.entries()) {
    const [{ affectedRows }] = await db.query(`INSERT INTO USER_ADMIN_PERMISSIONS (user_id, permission_id, granted_by)
      SELECT ?, permission_id, ? FROM ADMIN_PERMISSIONS WHERE code IN (?)`, [admin.user_id, admins[0].user_id, grants[i]]);
    if (affectedRows !== grants[i].length) throw new Error('The admin permission catalog is incomplete.');
  }
}

let db;
let pools = [];
let storage;
let commitStarted = false;
let inTransaction = false;
const uploaded = [];

try {
  const dbHost = (process.env.DB_HOST || '127.0.0.1').toLowerCase();
  const objectStore = new URL(process.env.S3_ENDPOINT || 'http://127.0.0.1:9000');
  if (process.env.NODE_ENV !== 'development' || !loopback.has(dbHost) || !loopback.has(objectStore.hostname)) {
    throw new Error('Use NODE_ENV=development with an isolated loopback MySQL database and MinIO endpoint.');
  }
  const password = process.env.CLINIC_FIXTURE_PASSWORD ?? '';
  const strength = evaluatePasswordStrength(password);
  if (!strength.isValid) throw new Error(strength.issues.join(' '));
  if (bcrypt.truncates(password)) {
    throw new Error('The shared development password must fit within 72 bytes.');
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const { createDbPool, pool, sosPool } = await import('../server/src/db/pool.js');
  const seedPool = createDbPool(1, { multipleStatements: true });
  pools = [pool, sosPool, seedPool];
  db = await seedPool.getConnection();
  try {
    await verifyMigrations(db);
  } catch (cause) {
    throw new Error('Could not verify migration readiness. Run setup-local-api.bat -SetupOnly first.', { cause });
  }
  const [[{ acquired }]] = await db.query("SELECT GET_LOCK(CONCAT('valetudo-seed:', SHA1(DATABASE())), 10) AS acquired");
  if (acquired !== 1) throw new Error('Another development seed is running. Retry after it finishes.');

  await db.beginTransaction();
  inTransaction = true;
  const registration = await readMassiveSeedRegistration(db);
  if (registration?.current) {
    const changed = await rotatePasswords(db, registration.members, passwordHash);
    commitStarted = true;
    await db.commit();
    console.log(`Reset the shared password for ${changed} massive fixture accounts.`);
  } else {
    const { people, upgrade } = await prepareRoster(db, registration);
    const students = people.filter(person => person.extraStudent);
    const { encrypt } = await import('../server/src/utils/cryptoVault.js');
    const { seedPatientHealth } = await import('./health-profiles.mjs');
    const { seedProfiles, seedVisits, seedPharmacy, seedAddedStudentVisits } = await import('./clinic.mjs');
    const [[{ today }]] = await db.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today");
    await seedPatientHealth({ db, people: registration ? students : people, today, encrypt, upgrade: upgrade && !registration });
    const [roles] = await db.query('SELECT code, role_id FROM ROLES');
    const ids = Object.fromEntries(roles.map(({ code, role_id }) => [code, role_id]));
    const byRole = Object.groupBy(people, person => person.role);
    await seedProfiles({ db, people: upgrade ? students : people, ids, today });
    if (!upgrade) {
      const { seedResponse, seedActivity } = await import('./response.mjs');
      storage = await import('../server/src/utils/s3Vault.js');
      await storage.ensureBucketExists(AbortSignal.timeout(8000));
      const namespace = `synthetic/massive-seed/${randomUUID()}`;
      const attach = async (name, spec, { encryptedEvidence = false } = {}) => {
        const buffer = await renderFixtureDocument(spec);
        const key = `${namespace}/${name}`;
        uploaded.push(key);
        // The responder evidence reader expects a vault envelope containing base64 file bytes.
        await storage.uploadToS3({ buffer: encryptedEvidence ? Buffer.from(encrypt(buffer.toString('base64'))) : buffer,
          key, mimeType: encryptedEvidence ? 'application/octet-stream' : 'application/pdf' });
        return { name, key, size: buffer.length };
      };
      const patients = people.filter(person => !person.extraStudent && ['STUDENT', 'FACULTY', 'NON_TEACHING'].includes(person.role));
      const context = { db, people, patients, byRole, ids, today, encrypt, attach };
      await grantAdminAccess(db, byRole.ADMIN);
      console.log('[seed] Account profiles and role assignments prepared.');
      const completed = await seedVisits(context);
      console.log('[seed] Appointments, live queues and encounters prepared.');
      await seedPharmacy({ ...context, completed });
      await seedResponse(context);
      await seedActivity({ ...context, completed });
    }
    await seedAddedStudentVisits({ db, students, byRole, today, encrypt });
    await rotatePasswords(db, people.map(person => [person.user_id, person.email]), passwordHash);
    await logAudit(db, { userId: people[0].user_id, action: upgrade ? 'UPDATE' : 'CREATE', table: 'USERS', recordId: people[0].user_id,
      newValue: { fixture: massiveSeedImport, user_ids: people.map(person => person.user_id), attachments_added: uploaded.length },
      ipAddress: '127.0.0.1' });
    commitStarted = true;
    await db.commit();
    console.log(upgrade ? 'Updated the student email format and added three student patients with visit histories.'
      : `Loaded ${people.length} synthetic accounts, 523 appointments, and ${uploaded.length} linked PDFs.`);
  }
} catch (error) {
  if (inTransaction && !commitStarted) {
    await db.rollback().catch(() => {});
    for (const key of uploaded) await storage.deleteFromS3(key).catch(() => {});
  }
  console.error('[seed] ' + (error.sql ? error.code : error.message));
  if (commitStarted) console.error('[seed] Commit confirmation was lost. Rerun to check whether the fixture was saved.');
  process.exitCode = 1;
} finally {
  db?.destroy();
  storage?.s3.destroy();
  await Promise.all(pools.map(pool => pool.end()));
}
