import JSZip from 'jszip';
import { incidentExportRows, renderIncidentCsv, renderIncidentWorkbook } from './incidentArchiveExport.js';
import { readIncidentReportPdf } from './incidentReportPdf.js';

export async function renderIncidentPdfBundle(reports, signal, { spreadsheetPeriod } = {}) {
  const zip = new JSZip();
  const pdfs = spreadsheetPeriod ? zip.folder('PDFs') : zip;
  for (const report of reports) {
    const buffer = await readIncidentReportPdf(report, signal);
    if (!buffer) return null;
    pdfs.file(`incident-report-IR${String(report.report_id).padStart(4, '0')}.pdf`, buffer);
  }
  signal.throwIfAborted();
  if (spreadsheetPeriod) {
    // Some PDFs may have been archived on demand during this export.
    const archivedReports = reports.map(report => ({ ...report, pdf_archived: true }));
    const rows = incidentExportRows(archivedReports);
    zip.file('incident-records.csv', renderIncidentCsv(rows));
    zip.file('incident-records.xlsx', await renderIncidentWorkbook(archivedReports, rows, spreadsheetPeriod));
    signal.throwIfAborted();
  }
  // The original PDFs already contain compressed streams.
  return zip.generateAsync({ type: 'nodebuffer' });
}

export async function logIncidentPdfBundleAccess(connection, reports, { viewerId, ipAddress }) {
  const rows = reports.map(report => [
    viewerId, report.patient_user_id, 'INCIDENT_REPORTS', report.report_id,
    'Incident Report PDF bulk download', ipAddress || 'Unknown',
  ]);
  for (let offset = 0; offset < rows.length; offset += 500) {
    await connection.query(
      `INSERT INTO PHI_ACCESS_LOGS
       (user_id, patient_user_id, table_affected, record_id, purpose, ip_address) VALUES ?`,
      [rows.slice(offset, offset + 500)],
    );
  }
}
