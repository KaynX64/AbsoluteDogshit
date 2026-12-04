// Initializes database migrations, policy, Redis, and object storage and closes shared clients at shutdown.

import { pool, sosPool } from '../db/pool.js';
import { runMigrations, verifyMigrations } from '../db/migrate.js';
import { loadServerPolicy } from '../utils/serverPolicyStore.js';
import { initRedis, redis } from '../utils/redisClient.js';
import { ensureBucketExists, s3 } from '../utils/s3Vault.js';
import { stopDashboardSnapshots } from '../analytics/dashboardSnapshots.js';
import { StartupError } from './startupError.js';

// Apply migrations, load policy, and initialize Redis and object storage before startup.
export async function initializeDependencies(signal) {
  if (process.env.NODE_ENV === 'production' || process.env.VALETUDO_SUPERVISED === '1') {
    if (process.env.DB_USER?.trim().toLowerCase() === 'root') {
      throw new StartupError('The API is configured to use the MySQL root account. Set DB_USER and DB_PASSWORD in server/.env to the dedicated runtime account.');
    }
    try {
      await verifyMigrations(pool);
    } catch (cause) {
      throw new StartupError('MySQL schema verification failed. Check the database connection, runtime account permissions, and migration status.', { cause });
    }
  } else {
    await runMigrations(pool);
  }
  signal.throwIfAborted();
  try {
    await loadServerPolicy();
  } catch (cause) {
    throw new StartupError('Could not load the server policy from MySQL. Check the stored policy and runtime account permissions.', { cause });
  }
  signal.throwIfAborted();

  await Promise.all([
    initRedis(),
    ensureBucketExists(AbortSignal.any([signal, AbortSignal.timeout(10_000)])),
  ]);
  signal.throwIfAborted();
}

// Close Redis, S3, and MySQL clients after requests and jobs have drained.
export async function closeDependencies() {
  await stopDashboardSnapshots();
  redis.disconnect();
  s3.destroy();
  await Promise.all([pool.end(), sosPool.end()]);
}
