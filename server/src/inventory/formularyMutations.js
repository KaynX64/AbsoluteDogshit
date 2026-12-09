// Creates and archives medicine catalog entries with transactional auditing.

import { inTransaction } from '../db/transaction.js';
import { logAudit } from '../utils/auditLogger.js';
import { fail } from '../utils/httpError.js';

const normalize = value => value.trim().replace(/\s+/g, ' ').toLowerCase();

// A single adjacent letter swap inside a brand word is eligible only when all
// other identity fields agree. Product suffixes and numbers have to match.
function hasTransposedBrandLetters(name, candidate) {
  if (name.length !== candidate.length) return false;
  const firstDifference = [...name.matchAll(/[a-z]{5,}/g)].find(({ 0: word, index }) =>
    candidate.slice(index, index + word.length) !== word);
  if (!firstDifference) return false;

  const { 0: word, index: start } = firstDifference;
  const offset = [...word].findIndex((letter, index) => letter !== candidate[start + index]);
  const index = start + offset;
  return offset < word.length - 1 &&
    name.slice(0, index) + name[index + 1] + name[index] + name.slice(index + 2) === candidate;
}

// Reject a matching active catalog entry or create one with an audit record.
export function createMedicine({ name, generic_name, form, strength, unit, reorder_level, userId, ipAddress }) {
  return inTransaction(async connection => {
    // Under REPEATABLE READ this primary-key scan also locks the gaps, so
    // concurrent requests cannot both commit after seeing no match.
    const [activeMedicines] = await connection.query(
      `SELECT name, generic_name, form, unit
       FROM MEDICINES FORCE INDEX (PRIMARY) WHERE is_active = TRUE AND deleted_at IS NULL FOR UPDATE`
    );
    const normalizedName = normalize(name);
    const duplicate = activeMedicines.some(medicine =>
      normalize(medicine.generic_name) === normalize(generic_name) &&
      normalize(medicine.form) === normalize(form) &&
      normalize(medicine.unit) === normalize(unit) &&
      (normalize(medicine.name) === normalizedName ||
        hasTransposedBrandLetters(normalizedName, normalize(medicine.name)))
    );

    if (duplicate) {
      throw fail('This medicine is already in the formulary.', 409);
    }

    const [result] = await connection.query(
      `INSERT INTO MEDICINES (name, generic_name, form, strength, unit, reorder_level)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [name, generic_name, form, strength, unit, reorder_level]
    );

    const medicineId = result.insertId;

    await logAudit(connection, {
      userId: userId,
      action: 'CREATE',
      table: 'MEDICINES',
      recordId: medicineId,
      oldValue: null,
      newValue: { name, generic_name, form, strength, reorder_level },
      ipAddress,
    });
    return medicineId;
  }, { repeatableRead: true, retries: 2 });
}

// Archive an existing medicine and record the change.
export function archiveMedicine({ medicineId, userId, ipAddress }) {
  // Lock the medicine row before archiving it and writing its audit entry.
  return inTransaction(async connection => {
    const [medRows] = await connection.query(
      'SELECT name, generic_name, strength FROM MEDICINES WHERE medicine_id = ? AND deleted_at IS NULL FOR UPDATE',
      [medicineId]
    );

    if (medRows.length === 0) {
      throw fail('Medicine definition not found or already deleted.');
    }

    const [activeBatches] = await connection.query(
      'SELECT COALESCE(SUM(quantity_on_hand), 0) as total_stock FROM MEDICINE_BATCHES WHERE medicine_id = ? AND deleted_at IS NULL AND quantity_on_hand > 0',
      [medicineId]
    );

    const stockRemaining = activeBatches[0]?.total_stock || 0;
    if (stockRemaining > 0) {
      throw fail(
        `Cannot delete "${medRows[0].name}". There are still ${stockRemaining} units in active stock. Dispose or dispense the stock before deleting this formulary entry.`
      );
    }

    await connection.query(
      'UPDATE MEDICINES SET is_active = FALSE, deleted_at = CURRENT_TIMESTAMP WHERE medicine_id = ?',
      [medicineId]
    );

    await connection.query(
      'UPDATE MEDICINE_BATCHES SET deleted_at = CURRENT_TIMESTAMP WHERE medicine_id = ?',
      [medicineId]
    );

    await logAudit(connection, {
      userId: userId,
      action: 'DELETE',
      table: 'MEDICINES',
      recordId: medicineId,
      oldValue: medRows[0],
      newValue: { operation: 'FORMULARY_DELETED', is_active: false },
      ipAddress,
    });
    return medRows[0];
  });
}
