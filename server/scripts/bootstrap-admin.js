import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool, sosPool } from '../src/db/pool.js';
import { inTransaction } from '../src/db/transaction.js';
import { evaluatePasswordStrength } from '../src/utils/passwordPolicy.js';

const [address, firstName, lastName] = process.argv.slice(2).map(value => value.trim());
const email = address?.toLowerCase();
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

try {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !firstName || !lastName || !password) {
    throw new Error('Set BOOTSTRAP_ADMIN_PASSWORD and pass the account email, first name, and last name.');
  }
  const strength = evaluatePasswordStrength(password, { email, firstName, lastName });
  if (!strength.isValid || bcrypt.truncates(password)) {
    throw new Error('Choose a unique password that meets the account password requirements and fits within 72 bytes.');
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await inTransaction(async connection => {
    const [[role]] = await connection.query("SELECT role_id FROM ROLES WHERE code = 'ADMIN' FOR UPDATE");
    const [[existing]] = await connection.query('SELECT user_id FROM USERS LIMIT 1');
    if (!role || existing) throw new Error('Administrator bootstrap requires a provisioned database with no accounts.');
    const [{ insertId }] = await connection.execute(
      'INSERT INTO USERS (email, password_hash, first_name, last_name) VALUES (?, ?, ?, ?)',
      [email, passwordHash, firstName, lastName],
    );
    await connection.execute('INSERT INTO USER_ROLES (user_id, role_id) VALUES (?, ?)', [insertId, role.role_id]);
    await connection.execute(`INSERT INTO USER_ADMIN_PERMISSIONS (user_id, permission_id)
      SELECT ?, permission_id FROM ADMIN_PERMISSIONS WHERE code = 'SUPER_ADMIN'`, [insertId]);
  }, { readCommitted: true });
  console.log('Created the initial administrator.');
} catch (error) {
  console.error('Administrator bootstrap failed:', error.code || error.message);
  process.exitCode = 1;
} finally {
  await Promise.all([pool.end(), sosPool.end()]);
}
