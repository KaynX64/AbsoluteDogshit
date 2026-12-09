import multer from 'multer';
import { commitAccountImport, previewAccountImport } from '../../../admin/accounts/accountImport.js';
import { listAccountImports, undoAccountImport } from '../../../admin/accounts/accountImportHistory.js';
import { requirePermission } from '../../../middleware/rbac.js';

const csvUpload = multer({
  limits: { files: 1, fields: 3, fieldSize: 8192, parts: 5 },
}).single('csv');

function parseUpload(req, res, next) {
  csvUpload(req, res, error => {
    if (!error) return next();
    res.status(400).json({ error: 'Upload one CSV file and valid batch settings.' });
  });
}

export function registerAccountImports(router, requireDatabaseAccess, io) {
  const gate = [requireDatabaseAccess, requirePermission('USERS_MANAGE')];
  for (const [action, run] of [['preview', previewAccountImport], ['commit', commitAccountImport]]) {
    router.post(`/db/account-import/${action}`, ...gate, parseUpload, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const result = await run({
          actorId: req.user.user_id, ipAddress: req.ip, file: req.file?.buffer, fileName: req.file?.originalname,
          defaults: req.body?.defaults, batchId: req.body?.batchId, previewToken: req.body?.previewToken,
        });
        res.status(action === 'commit' && !result.replayed ? 201 : 200).json(result);
      } catch (error) {
        if (error.status) return res.status(error.status).json({ error: error.message, rows: error.rows });
        if (error.commitUncertain) {
          return res.status(503).json({ error: 'The import outcome is uncertain. Retry this confirmation to check the batch.' });
        }
        console.error('[Account import failed]', error.code ?? 'UNKNOWN');
        res.status(500).json({ error: 'Could not complete the account import. Retry this step.' });
      }
    });
  }

  router.get('/db/account-import/batches', ...gate, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(await listAccountImports({ actorId: req.user.user_id, page: req.query.page }));
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error('[Account import history failed]', error.code ?? 'UNKNOWN');
      return res.status(500).json({ error: 'Could not load import history.' });
    }
  });

  router.post('/db/account-import/batches/:importerId/:batchId/undo', ...gate, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { replayed, userIds } = await undoAccountImport({
        actorId: req.user.user_id, ipAddress: req.ip, importerId: req.params.importerId, batchId: req.params.batchId,
      });
      for (const userId of userIds) io?.in(`user:${userId}`).disconnectSockets(true);
      return res.json({ replayed });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      if (error.commitUncertain) {
        return res.status(503).json({ error: 'The undo outcome is uncertain. Retry to check whether the batch was undone.' });
      }
      console.error('[Account import undo failed]', error.code ?? 'UNKNOWN');
      return res.status(500).json({ error: 'Could not undo this import. Retry this step.' });
    }
  });
}
