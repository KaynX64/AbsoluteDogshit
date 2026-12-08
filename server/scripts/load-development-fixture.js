import { readFile } from 'node:fs/promises';
import { knownDemoIdentity } from '../src/db/migrations/019-mobile-google-sign-in.js';
import { legacyMassiveSeedIdentity, readMassiveSeedMembers } from './massive-seed-identity.js';

const schemaPath = new URL('../schema.sql', import.meta.url);
const fixturePath = new URL('../seedData.sql', import.meta.url);

export async function loadDevelopmentFixture(connection, database) {
  const [schema, fixture] = await Promise.all([
    readFile(schemaPath, 'utf8'),
    readFile(fixturePath, 'utf8'),
  ]);
  await connection.query(schema.replaceAll('`valetudo_healthlink`', connection.escapeId(database)));
  await connection.query("SET @fixture_password_hash = CONCAT('disabled-', HEX(RANDOM_BYTES(32)))");
  await connection.query(fixture);
}

export async function seedDevelopmentAccounts(connection, passwordHash, { resetPassword = false } = {}) {
  // The SQL fixture commits its own transaction, so hold a session lock across the empty check.
  const [[{ acquired }]] = await connection.query(
    "SELECT GET_LOCK(CONCAT('valetudo-seed:', SHA1(DATABASE())), 10) AS acquired",
  );
  if (acquired !== 1) throw new Error('Could not acquire the development fixture lock.');
  try {
    const [[account]] = await connection.query('SELECT user_id FROM USERS LIMIT 1');
    if (!account) {
      await connection.query('SET @fixture_password_hash = ?', [passwordHash]);
      await connection.query(await readFile(fixturePath, 'utf8'));
      return { loaded: true, updated: 0 };
    }

    const members = await readMassiveSeedMembers(connection);
    const registeredFixture = members.length ? ' OR (user_id, email) IN (?)' : '';
    const identityParams = members.length ? [members] : [];
    const developmentIdentity = `(${knownDemoIdentity}) OR (${legacyMassiveSeedIdentity})${registeredFixture}`;
    const [[{ matches }]] = await connection.query(`SELECT COUNT(*) AS matches FROM USERS WHERE ${developmentIdentity}`, identityParams);
    if (!matches) throw new Error('The database has accounts and contains no recognized development fixture.');

    const [{ affectedRows }] = await connection.query(
      `UPDATE USERS SET password_hash = ?, is_active = TRUE, version = version + 1,
                        session_version = session_version + 1
       WHERE (${developmentIdentity}) AND deleted_at IS NULL AND google_subject IS NULL
         AND (BINARY password_hash LIKE 'disabled-%' OR (? = TRUE AND is_active = TRUE))`,
      [passwordHash, ...identityParams, resetPassword],
    );
    return { loaded: false, updated: affectedRows };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.query("DO RELEASE_LOCK(CONCAT('valetudo-seed:', SHA1(DATABASE())))");
  }
}
