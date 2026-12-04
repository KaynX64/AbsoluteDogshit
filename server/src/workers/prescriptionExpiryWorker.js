// Runs prescription expiry and notifies clients of committed status changes.

import { pool } from '../db/pool.js';
import { expireDuePrescriptions } from '../documents/prescriptions/expirePrescriptions.js';
import { drainDueBatches } from './dueBatches.js';

// Expire eligible prescriptions and broadcast their committed status changes.
export function processPrescriptionExpiry(io, signal) {
  return drainDueBatches(expireDuePrescriptions, async ids => {
    console.log(`[Prescription Expiry Worker] Marked ${ids.length} prescription(s) as expired.`);
    if (io) {
      const [owners] = await pool.query('SELECT DISTINCT patient_user_id, doctor_user_id FROM PRESCRIPTIONS WHERE prescription_id IN (?)', [ids]);
      const rooms = [...new Set(owners.flatMap(row => [`user:${row.patient_user_id}`, `user:${row.doctor_user_id}`]))];
      if (rooms.length) io.to(rooms).emit('prescription:status_changed', {});
    }
  }, signal);
}
