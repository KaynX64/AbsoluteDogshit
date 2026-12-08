import { readFile } from 'node:fs/promises';
import { legacyMassiveSeedIdentity, massiveSeedRoster, originalMassiveSeedRoster } from '../server/scripts/massive-seed-identity.js';

const rosterColumns = 'user_id, email, first_name, last_name, google_subject, deleted_at';
const stagedIdentity = "BINARY password_hash LIKE 'disabled-massive-seed-v3-%'";
const previousStagedIdentity = "BINARY password_hash LIKE 'disabled-massive-seed-v2-%'";
const newStudents = massiveSeedRoster.filter(member => member.extraStudent);

function validateRoster(rows, roster, field, registered = []) {
  const byEmail = new Map(rows.map(row => [row.email.toLowerCase(), row]));
  if (rows.length !== roster.length) throw new Error('The massive fixture roster is incomplete.');
  return roster.map((member, index) => {
    const row = byEmail.get(member[field].toLowerCase());
    if (!row || (registered.length && row.user_id !== registered[index][0])) {
      throw new Error('The massive fixture roster is incomplete or has unexpected addresses.');
    }
    return { ...row, originalEmail: row.email, ...member };
  });
}

async function assertUnassigned(db, people) {
  const [[{ assigned }]] = await db.query('SELECT COUNT(*) AS assigned FROM USER_ROLES WHERE user_id IN (?)',
    [people.map(person => person.user_id)]);
  if (assigned) throw new Error('Existing massive fixture accounts already have roles, but their import audit entry is missing.');
}

async function assertAddressesAvailable(db, people) {
  const intendedIds = new Map(people.map(person => [person.email.toLowerCase(), person.user_id]));
  const [existing] = await db.query('SELECT user_id, email FROM USERS WHERE email IN (?)',
    [massiveSeedRoster.map(person => person.email)]);
  if (existing.some(row => intendedIds.get(row.email.toLowerCase()) !== row.user_id)) {
    throw new Error('A planned massive fixture address already belongs to another account. The import was cancelled.');
  }
}

async function insertRoster(db, additionsOnly) {
  await db.execute('SET @massive_seed_add_students_only = ?', [additionsOnly]);
  await db.query(await readFile(new URL('../MassiveSeed.sql', import.meta.url), 'utf8'));
  const [rows] = await db.query(`SELECT ${rosterColumns} FROM USERS WHERE ${stagedIdentity}`);
  return validateRoster(rows, additionsOnly ? newStudents : massiveSeedRoster, 'email');
}

export async function prepareRoster(db, registration) {
  const [staged] = await db.query(`SELECT user_id FROM USERS WHERE ${stagedIdentity}`);
  const [previousStaged] = await db.query(`SELECT user_id FROM USERS WHERE ${previousStagedIdentity}`);
  const [legacy] = await db.query(`SELECT user_id FROM USERS WHERE ${legacyMassiveSeedIdentity}`);
  const registered = registration?.members ?? [];
  const candidates = [staged, previousStaged, legacy, registered].filter(rows => rows.length);
  if (candidates.length > 1) throw new Error('More than one roster version exists. Use a local database with one intact roster.');
  if (!candidates.length) {
    await assertAddressesAvailable(db, []);
    return { people: await insertRoster(db, false), upgrade: false };
  }

  const selectedIds = registered.length ? registered.map(([id]) => id) : candidates[0].map(row => row.user_id);
  const [locked] = await db.query(`SELECT ${rosterColumns} FROM USERS WHERE user_id IN (?) FOR UPDATE`, [selectedIds]);
  if (staged.length) {
    const people = validateRoster(locked, massiveSeedRoster, 'email');
    await assertUnassigned(db, people);
    return { people, upgrade: false };
  }

  const people = validateRoster(locked, originalMassiveSeedRoster, legacy.length ? 'legacyEmail' : 'previousEmail', registered);
  const renamed = people.filter(person => person.originalEmail.toLowerCase() !== person.email.toLowerCase());
  if (renamed.some(person => person.google_subject !== null)) {
    throw new Error('A fixture account being renamed has a linked Google identity. The import was cancelled.');
  }
  let upgrade = registered.length > 0;
  if (legacy.length) {
    const [[prior]] = await db.execute(`SELECT audit_id FROM AUDIT_LOGS WHERE user_id = ? AND table_affected = 'USERS'
      AND record_id = ? AND action = 'CREATE' AND JSON_UNQUOTE(JSON_EXTRACT(new_value, '$.fixture')) = 'massive-seed-v1'
      LIMIT 1`, [people[0].user_id, people[0].user_id]);
    upgrade = Boolean(prior);
  }
  if (!upgrade) await assertUnassigned(db, people);
  await assertAddressesAvailable(db, people);
  for (const person of renamed) {
    await db.execute('UPDATE USERS SET email = ?, version = version + 1 WHERE user_id = ?', [person.email, person.user_id]);
  }
  return { people: [...people, ...await insertRoster(db, true)], upgrade };
}

export async function rotatePasswords(db, members, passwordHash) {
  const [{ affectedRows }] = await db.query(`UPDATE USERS
    SET password_hash = ?, is_active = TRUE, version = version + 1, session_version = session_version + 1
    WHERE (user_id, email) IN (?) AND deleted_at IS NULL AND google_subject IS NULL
      AND (is_active = TRUE OR BINARY password_hash LIKE 'disabled-%')`, [passwordHash, members]);
  if (!affectedRows) throw new Error('No massive fixture accounts are eligible for a password reset.');
  return affectedRows;
}
