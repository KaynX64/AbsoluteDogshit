import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { evaluatePasswordStrength } from '../src/utils/passwordPolicy.js';
import { seedDevelopmentAccounts } from './load-development-fixture.js';

const loopback = ['127.0.0.1', 'localhost', '::1'];
const password = process.env.CLINIC_FIXTURE_PASSWORD;
let pools = [];
let connection;

try {
  if (process.env.NODE_ENV !== 'development' || !loopback.includes(process.env.DB_HOST || '127.0.0.1')) {
    throw new Error('Use NODE_ENV=development with an isolated loopback database.');
  }
  if (!password || !evaluatePasswordStrength(password).isValid || bcrypt.truncates(password)) {
    throw new Error('Set CLINIC_FIXTURE_PASSWORD to a development password that meets the account password requirements and fits within 72 bytes.');
  }

  const { createDbPool, pool, sosPool } = await import('../src/db/pool.js');
  pools = [pool, sosPool];
  const fixturePool = createDbPool(1, { multipleStatements: true });
  pools.push(fixturePool);
  connection = await fixturePool.getConnection();
  const { loaded, restored } = await seedDevelopmentAccounts(connection, await bcrypt.hash(password, 10));
  console.log(loaded
    ? 'Loaded the development fixture with password sign-in enabled.'
    : `Restored password sign-in for ${restored} development fixture accounts.`);
} catch (error) {
  console.error('Development fixture failed:', error.code || error.message);
  process.exitCode = 1;
} finally {
  connection?.destroy();
  await Promise.all(pools.map(pool => pool.end()));
}
