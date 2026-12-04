// Serves authenticated desktop cache bootstrap requests in legacy or paginated form.

import { authenticateToken } from '../../auth/middleware.js';
import { requirePermission } from '../../middleware/rbac.js';
import { pool } from '../../db/pool.js';
import { decodeBootstrapCursor, encodeBootstrapCursor } from '../../sync/bootstrapCursor.js';
import { readBootstrapPage, readLegacyBootstrap, startBootstrapScan } from '../../sync/bootstrapReads.js';

// Mount the workstation cache bootstrap read.
export function registerSyncBootstrap(router) {
  // Validate bootstrap parameters and return legacy data or a bounded page.
  router.get('/bootstrap', authenticateToken, requirePermission('CLINICAL_SYNC', { nonAdminRoles: ['NURSE', 'DOCTOR', 'DENTIST'] }), async (req, res) => {
    const { paging, checkpoint, cursor, lastSyncedAt } = req.query;
    const userId = req.user.user_id;
    const clinicianId = req.user.roles.some(role => ['DOCTOR', 'DENTIST'].includes(role)) ? userId : null;
    try {
      let result;
      if (paging === '1') {
        let scan;
        if (cursor !== undefined) {
          scan = decodeBootstrapCursor(cursor, userId);
          if (!scan) return res.status(400).json({ error: 'Invalid bootstrap cursor.' });
        } else {
          const since = checkpoint === undefined ? null : Math.floor(Date.parse(checkpoint) / 1000);
          if (since !== null && (typeof checkpoint !== 'string' || !Number.isFinite(since) || since < 0)) {
            return res.status(400).json({ error: 'Invalid bootstrap checkpoint.' });
          }
          scan = await startBootstrapScan(since);
        }
        const { nextScan, ...page } = await readBootstrapPage(scan, clinicianId);
        result = { ...page, nextCursor: nextScan ? encodeBootstrapCursor(nextScan, userId) : null };
      } else {
        result = await readLegacyBootstrap(lastSyncedAt ? new Date(lastSyncedAt) : null, clinicianId);
      }

      const auditRow = (patientId, table, recordId) => [userId, patientId, table, recordId, 'Clinical offline sync', req.ip];
      const records = [
        ...result.patients.map(p => auditRow(p.user_id, 'HEALTH_PROFILES', p.user_id)),
        ...result.emrRecords.map(e => auditRow(e.patient_user_id, 'EMR_RECORDS', e.emr_id)),
      ];
      if (records.length) {
        await pool.query(`INSERT INTO PHI_ACCESS_LOGS
          (user_id, patient_user_id, table_affected, record_id, purpose, ip_address) VALUES ?`, [records]);
      }
      res.json({ ...result, scopeVersion: 1, bootstrappedAt: new Date().toISOString() });
    } catch (error) {
      console.error('[Sync Bootstrap Error]:', error.code || error.name);
      res.status(500).json({ error: 'Failed to retrieve bootstrap cache.' });
    }
  });
}
