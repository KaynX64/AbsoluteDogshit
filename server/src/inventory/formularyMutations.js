// Creates and archives medicine catalog entries with transactional auditing.

import { inTransaction } from '../db/transaction.js';
import { logAudit } from '../utils/auditLogger.js';
import { fail } from '../utils/httpError.js';
import { duplicateMedicineMessage, findFormularyMatches, findIngredientMatches, selectIngredientMessage } from './formularyIdentity.js';

export function createIngredient({ name, reviewedIngredients, userId, ipAddress }) {
  return inTransaction(async connection => {
    const [rows] = await connection.query('SELECT name FROM FORMULARY_INGREDIENTS ORDER BY name');
    const { existingIngredient, similarIngredients } = findIngredientMatches(name, rows.map(row => row.name));
    if (existingIngredient) return { ingredientName: existingIngredient, created: false };

    const reviewed = new Set(reviewedIngredients);
    if (similarIngredients.some(ingredient => !reviewed.has(ingredient))) return { similarIngredients };

    let result;
    try {
      [result] = await connection.query('INSERT INTO FORMULARY_INGREDIENTS (name) VALUES (?)', [name]);
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [[existing]] = await connection.query('SELECT name FROM FORMULARY_INGREDIENTS WHERE name = ? FOR SHARE', [name]);
      if (!existing) throw error;
      return { ingredientName: existing.name, created: false };
    }

    await logAudit(connection, {
      userId,
      action: 'CREATE',
      table: 'FORMULARY_INGREDIENTS',
      recordId: result.insertId,
      oldValue: null,
      newValue: { name },
      ipAddress,
    });
    return { ingredientName: name, created: true };
  }, { sessionLock: 'valetudo-formulary' });
}

// Create a medicine catalog entry and its audit record.
export function createMedicine({ name, generic_name, form, strength, unit, reorder_level, reviewedMedicineIds, userId, ipAddress }) {
  // Hold the registration lock through commit so a concurrent request sees the new entry.
  return inTransaction(async connection => {
    const [[ingredient]] = await connection.query('SELECT name FROM FORMULARY_INGREDIENTS WHERE name = ? FOR SHARE', [generic_name]);
    if (!ingredient) throw fail(selectIngredientMessage);

    const [medicines] = await connection.query(
      'SELECT medicine_id, name, generic_name, form, strength FROM MEDICINES WHERE deleted_at IS NULL ORDER BY name, medicine_id',
    );
    const { exactDuplicate, possibleDuplicates } = findFormularyMatches({ name, generic_name: ingredient.name, form, strength }, medicines);
    if (exactDuplicate) throw fail(duplicateMedicineMessage, 409);
    const reviewedIds = new Set(reviewedMedicineIds);
    if (possibleDuplicates.some(medicine => !reviewedIds.has(medicine.medicine_id))) {
      return { possibleDuplicates };
    }

    const [result] = await connection.query(
      `INSERT INTO MEDICINES (name, generic_name, form, strength, unit, reorder_level)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [name, ingredient.name, form, strength, unit || 'pcs', reorder_level]
    );

    const medicineId = result.insertId;

    await logAudit(connection, {
      userId: userId,
      action: 'CREATE',
      table: 'MEDICINES',
      recordId: medicineId,
      oldValue: null,
      newValue: { name, generic_name: ingredient.name, form, strength, reorder_level },
      ipAddress,
    });
    return { medicineId, ingredientName: ingredient.name };
  }, { sessionLock: 'valetudo-formulary' });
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
