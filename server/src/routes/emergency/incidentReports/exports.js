import { authenticateToken } from '../../../auth/middleware.js';
import { pool } from '../../../db/pool.js';
import { inTransaction } from '../../../db/transaction.js';
import {
  campusPeriodBounds, incidentExportRows, renderIncidentCsv, renderIncidentWorkbook,
} from '../../../emergency/incidentArchiveExport.js';
import { logIncidentPdfBundleAccess, renderIncidentPdfBundle } from '../../../emergency/incidentPdfBundle.js';
import { requireIncidentRecordsView } from '../../../emergency/incidentRecordAccess.js';
import { logAudit } from '../../../utils/auditLogger.js';
import { parseReportPeriod } from '../../../utils/reportPeriod.js';

const matchingReports = `
  FROM INCIDENT_REPORTS ir
  JOIN EMERGENCY_ALERTS a ON a.alert_id = ir.alert_id
  WHERE ir.resolved_at >= ? AND ir.resolved_at < ?`;
const reportIdField = 'CAST(ir.report_id AS CHAR) AS report_id';
const spreadsheetFields = `
  CAST(ir.alert_id AS CHAR) AS alert_id,
  ir.resolved_at, a.response_time_seconds,
  (ir.pdf_s3_key IS NOT NULL AND ir.pdf_s3_key <> '') AS pdf_archived`;
const bundleFields = `
  CAST(ir.patient_user_id AS CHAR) AS patient_user_id, ir.pdf_s3_key`;
const contentTypes = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
  all: 'application/zip',
};

function requireExportPeriod(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  const period = parseReportPeriod(req.query.period);
  if (!period) return res.status(400).json({ error: 'Choose a valid date, month, year, or date range.' });
  req.incidentExportPeriod = period;
  next();
}

export function registerIncidentExportRoutes(router) {
  const access = [authenticateToken, requireIncidentRecordsView, requireExportPeriod];

  router.get('/incident-reports/export/preview', ...access, async (req, res) => {
    try {
      const bounds = campusPeriodBounds(req.incidentExportPeriod.range);
      const [[{ count }]] = await pool.query(`SELECT COUNT(*) AS count ${matchingReports}`, bounds);
      res.json({ count: Number(count) });
    } catch (error) {
      console.error('[Incident Export Preview Error]:', error.code || error.name);
      res.status(500).json({ error: 'Could not count incident records. Try again.' });
    }
  });

  router.get('/incident-reports/export', ...access, async (req, res) => {
    const { format, period } = req.query;
    if (typeof format !== 'string' || !Object.hasOwn(contentTypes, format)) {
      return res.status(400).json({ error: 'Choose Excel, CSV, PDF ZIP, or Export All.' });
    }

    const { range, label } = req.incidentExportPeriod;
    const exportAll = format === 'all';
    const includesPdfs = format === 'zip' || exportAll;
    const fields = [reportIdField];
    if (format !== 'zip') fields.push(spreadsheetFields);
    if (includesPdfs) fields.push(bundleFields);
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    try {
      const [records] = await pool.query(`
        SELECT ${fields.join(', ')}
        ${matchingReports}
        ORDER BY ir.resolved_at DESC, ir.report_id DESC`, campusPeriodBounds(range));
      if (controller.signal.aborted) return;
      if (!records.length) return res.status(404).json({ error: 'No incident records match this period.' });

      let file;
      if (includesPdfs) {
        file = await renderIncidentPdfBundle(records, controller.signal, { spreadsheetPeriod: exportAll ? label : undefined });
      } else {
        const rows = incidentExportRows(records);
        file = format === 'csv' ? renderIncidentCsv(rows) : await renderIncidentWorkbook(records, rows, label);
      }
      if (controller.signal.aborted) return;
      if (!file) {
        return res.status(503).json({ error: 'One or more report PDFs are still being prepared. Try again shortly.' });
      }

      const viewerId = req.user.user_id;
      await inTransaction(async connection => {
        if (includesPdfs) {
          await logIncidentPdfBundleAccess(connection, records, { viewerId, ipAddress: req.ip });
        }
        await logAudit(connection, {
          userId: viewerId,
          action: 'EXPORT',
          table: 'INCIDENT_REPORTS',
          recordId: null,
          newValue: { period: label, format, rowCount: records.length },
          ipAddress: req.ip,
        });
      });
      if (controller.signal.aborted) return;

      const name = exportAll ? 'HealthLink-Incident-Export-All' : includesPdfs ? 'HealthLink-Incident-PDFs' : 'HealthLink-Incident-Records';
      const extension = includesPdfs ? 'zip' : format;
      const filename = `${name}-${period.replace('..', '-to-')}-${Date.now()}.${extension}`;
      res.append('Access-Control-Expose-Headers', 'Content-Disposition');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Type', contentTypes[format]);
      res.send(file);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('[Incident Export Error]:', error.code || error.name);
      res.status(500).json({ error: includesPdfs
        ? 'Could not prepare the ZIP. Try again.'
        : 'Could not prepare the incident records export. Try again.' });
    } finally {
      res.off('close', abort);
    }
  });
}
