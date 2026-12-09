// Runs database work with a pooled transaction and handles commit, rollback, and release.

import { pool } from './pool.js';
import { setTimeout as delay } from 'node:timers/promises';

// Run work with a pooled connection and handle commit, rollback, and cleanup.
const retryable = new WeakSet();

async function runTransaction(work, repeatableRead) {
  const connection = await pool.getConnection();
  let reusable = false;
  let phase = 'setup';
  try {
    if (repeatableRead) await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.beginTransaction();
    reusable = true;
    phase = 'work';
    const result = await work(connection);
    phase = 'commit';
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
      if (phase === 'work' && ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) {
        retryable.add(error);
      }
    } catch {
      reusable = false;
    }
    throw error;
  } finally {
    if (reusable) connection.release();
    else connection.destroy();
  }
}

export async function inTransaction(work, { repeatableRead = false, retries = 0 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await runTransaction(work, repeatableRead);
    } catch (error) {
      if (!retryable.delete(error) || attempt >= retries) throw error;
      await delay(20 * (attempt + 1) + Math.floor(Math.random() * 20));
    }
  }
}
