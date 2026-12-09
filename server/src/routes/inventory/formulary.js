// Handles medicine catalog creation and archival and publishes inventory updates.

import { authenticateToken } from '../../auth/middleware.js';
import { requireRoles } from '../../middleware/rbac.js';
import { archiveMedicine, createIngredient, createMedicine } from '../../inventory/formularyMutations.js';
import { normalizeIngredientName } from '../../inventory/formularyIdentity.js';

// Mount medicine creation and archival endpoints.
export function registerFormularyRoutes(router, io) {
  router.post('/ingredients', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'ADMIN'), async (req, res) => {
    const { name: rawName, reviewed_ingredients: reviewedIngredients = [] } = req.body ?? {};
    const name = typeof rawName === 'string' ? normalizeIngredientName(rawName) : '';
    if (!name || [...name].length > 150) {
      return res.status(400).json({ error: 'Enter a generic ingredient name of 1 to 150 characters.' });
    }
    if (!Array.isArray(reviewedIngredients) || reviewedIngredients.some(value => typeof value !== 'string')) {
      return res.status(400).json({ error: 'Reviewed ingredients must be a list of names.' });
    }

    try {
      const { ingredientName, created, similarIngredients } = await createIngredient({
        name, reviewedIngredients, userId: req.user.user_id, ipAddress: req.ip,
      });
      if (similarIngredients) {
        return res.status(409).json({ error: 'Review the similar ingredients before adding this one.', similarIngredients });
      }
      return res.status(created ? 201 : 200).json({
        ingredientName,
        message: created ? `"${ingredientName}" added to the ingredient list.` : `"${ingredientName}" selected from the ingredient list.`,
      });
    } catch (error) {
      console.error('[Formulary Ingredient Error]:', error.code ?? error.name);
      return res.status(500).json({ error: 'Could not add the ingredient.' });
    }
  });

  // =============================================================================
  // 3. MASTER FORMULARY REGISTRATION
  // =============================================================================

  // Validate and create a formulary entry and publish the inventory refresh.
  router.post('/medicines', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'ADMIN'), async (req, res) => {
    const body = req.body ?? {};
    const { unit, reorder_level: rawReorderLevel, reviewed_medicine_ids: reviewedMedicineIds = [] } = body;
    const [name, generic_name, form, strength] = ['name', 'generic_name', 'form', 'strength']
      .map(field => typeof body[field] === 'string' ? body[field].trim() : '');

    if (!name || !generic_name || !form || !strength) {
      return res.status(400).json({ error: 'name, generic_name, form, and strength are required.' });
    }
    if (!Array.isArray(reviewedMedicineIds) || reviewedMedicineIds.some(id => !Number.isSafeInteger(id) || id <= 0)) {
      return res.status(400).json({ error: 'Reviewed medicine IDs must be positive integers.' });
    }

    const reorder_level = rawReorderLevel === undefined || rawReorderLevel === null || rawReorderLevel === ''
      ? 15 : Number(rawReorderLevel);
    if (!Number.isInteger(reorder_level) || reorder_level < 0 || reorder_level > 2147483647 ||
        (rawReorderLevel != null && !['number', 'string'].includes(typeof rawReorderLevel))) {
      return res.status(400).json({ error: 'Reorder level must be a nonnegative integer.' });
    }

    try {
      const { medicineId, ingredientName, possibleDuplicates } = await createMedicine({
        name, generic_name, form, strength, unit, reorder_level, reviewedMedicineIds, userId: req.user.user_id, ipAddress: req.ip,
      });
      if (possibleDuplicates) {
        return res.status(409).json({ error: 'Review the possible duplicates before adding this medicine.', possibleDuplicates });
      }

      if (io) io.emit('inventory:updated');

      res.status(201).json({
        message: `Medicine "${name}" (${ingredientName}) added to hospital formulary.`,
        medicineId,
      });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error('[Formulary Mutation Error]:', error.code ?? error.name);
      return res.status(500).json({ error: 'Could not save the formulary change.' });
    }
  });

  // Archive a medicine through the audited service and publish the inventory refresh.
  router.delete('/medicines/:id', authenticateToken, requireRoles('NURSE', 'ADMIN'), async (req, res) => {
    const medicineId = Number(req.params.id);
    try {
      const medicine = await archiveMedicine({ medicineId, userId: req.user.user_id, ipAddress: req.ip });

      if (io) io.emit('inventory:updated');

      res.json({ message: `Medicine "${medicine.name}" (${medicine.strength}) deleted from formulary.` });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error('[Formulary Mutation Error]:', error.code ?? error.name);
      return res.status(500).json({ error: 'Could not save the formulary change.' });
    }
  });
}
