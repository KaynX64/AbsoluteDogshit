import multer from 'multer';
import { commitAccountImport, previewAccountImport } from '../../../admin/accounts/accountImport.js';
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

export function registerAccountImports(router, requireDatabaseAccess) {
  const gate = [requireDatabaseAccess, requirePermission('USERS_MANAGE'), parseUpload];
  for (const [action, run] of [['preview', previewAccountImport], ['commit', commitAccountImport]]) {
    router.post(`/db/account-import/${action}`, ...gate, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const result = await run({
          actorId: req.user.user_id, ipAddress: req.ip, file: req.file?.buffer,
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
}
