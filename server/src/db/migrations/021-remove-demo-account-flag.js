import bcrypt from 'bcryptjs';
import { knownDemoIdentity } from './019-mobile-google-sign-in.js';
import { readColumn } from './schema.js';

const originalSeedHash = '$2b$10$Y5.xe6H/ZbWi0K/RYcQE2uGPh9hdAn/vKWCit/EMDrpqigeOQ45n.';

export default {
  version: 21,
  name: 'Remove demo account flag',
  async prepare(connection) {
    const [accounts] = await connection.query('SELECT user_id FROM USERS WHERE is_demo_account = TRUE');
    return { flaggedIds: accounts.map(account => account.user_id) };
  },
  async schema(connection) {
    if (await readColumn(connection, 'USERS', 'is_demo_account')) {
      await connection.query('ALTER TABLE USERS DROP COLUMN is_demo_account');
    }
  },
  async data(connection, { flaggedIds }) {
    // The clinic seed script used a new bcrypt salt. Check its accounts too.
    const [accounts] = await connection.query(`SELECT user_id, password_hash FROM USERS
      WHERE (${knownDemoIdentity}) OR BINARY password_hash = ? OR user_id IN (?)`,
      [originalSeedHash, flaggedIds.length ? flaggedIds : [null]]);
    for (const { user_id, password_hash } of accounts) {
      if (password_hash === originalSeedHash || await bcrypt.compare('Password123!', password_hash)) {
        await connection.execute(`UPDATE USERS SET is_active = FALSE,
          password_hash = CONCAT('disabled-', HEX(RANDOM_BYTES(32)))
          WHERE user_id = ? AND BINARY password_hash = ?`, [user_id, password_hash]);
      }
    }
  },
};
