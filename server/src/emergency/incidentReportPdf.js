import { generateAndStoreIncidentReportPDF } from '../documents/documentService.js';
import { getBufferFromS3 } from '../utils/s3Vault.js';

// Load the same official PDF for individual and bulk downloads.
export async function readIncidentReportPdf(report, signal) {
  signal?.throwIfAborted();
  const key = report.pdf_s3_key || await generateAndStoreIncidentReportPDF(report.report_id);
  signal?.throwIfAborted();
  return key ? getBufferFromS3(key, signal) : null;
}
