// Handles medicine catalog creation and archival and publishes inventory updates.

import { authenticateToken } from '../../auth/middleware.js';
import { requireRoles } from '../../middleware/rbac.js';
import { archiveMedicine, createMedicine } from '../../inventory/formularyMutations.js';

// Mount medicine creation and archival endpoints.
export function registerFormularyRoutes(router, io) {
  // =============================================================================
  // 3. MASTER FORMULARY REGISTRATION
  // =============================================================================

  // Validate and create a formulary entry and publish the inventory refresh.
  router.post('/medicines', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'ADMIN'), async (req, res) => {
    const { name, generic_name, form, strength, unit, reorder_level: rawReorderLevel } = req.body ?? {};

    const fields = { name, generic_name, form, strength, unit: unit || 'pcs' };
    const fieldLengths = { name: 150, generic_name: 150, form: 50, strength: 50, unit: 20 };
    for (const [field, value] of Object.entries(fields)) {
      if (typeof value !== 'string' || !value.trim() || value.trim().length > fieldLengths[field]) {
        return res.status(400).json({ error: `${field} must contain 1 to ${fieldLengths[field]} characters.` });
      }
      fields[field] = value.trim();
    }

    const reorder_level = rawReorderLevel === undefined || rawReorderLevel === null || rawReorderLevel === ''
      ? 15 : Number(rawReorderLevel);
    if (!Number.isInteger(reorder_level) || reorder_level < 0 || reorder_level > 2147483647 ||
        (rawReorderLevel != null && !['number', 'string'].includes(typeof rawReorderLevel))) {
      return res.status(400).json({ error: 'Reorder level must be a nonnegative integer.' });
    }

    try {
      const medicineId = await createMedicine({ ...fields, reorder_level, userId: req.user.user_id, ipAddress: req.ip });

      if (io) io.emit('inventory:updated');
      res.status(201).json({
        message: `Medicine "${fields.name}" (${fields.generic_name}) added to hospital formulary.`,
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
