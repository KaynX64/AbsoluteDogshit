import ExcelJS from 'exceljs';

const columns = [
  { header: 'Incident report number', width: 28 },
  { header: 'SOS reference', width: 23 },
  { header: 'Resolved timestamp (Asia/Manila)', width: 37 },
  { header: 'Response time (seconds)', width: 27 },
  { header: 'PDF archive status', width: 22 },
];

// All incident records postdate Manila's adoption of UTC+08:00.
const campusOffset = '+08:00';
const campusDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Manila',
  dateStyle: 'short',
  timeStyle: 'medium',
});

// Bind Date objects to use the same MySQL driver conversion as incident report filing.
export const campusPeriodBounds = ({ start, end }) =>
  [start, end].map(day => new Date(`${day}T00:00:00${campusOffset}`));

export function incidentExportRows(records) {
  return records.map(record => [
    `IR-#${record.report_id.padStart(4, '0')}`,
    `SOS-#${record.alert_id.padStart(4, '0')}`,
    campusDateTime.format(record.resolved_at).replace(' ', 'T') + campusOffset,
    record.response_time_seconds,
    record.pdf_archived ? 'Archived' : 'Pending',
  ]);
}

export function renderIncidentCsv(rows) {
  // Identifiers are prefixed numeric IDs, and all other cells are timestamps, numbers, or fixed labels.
  return '\uFEFF' + [columns.map(({ header }) => header), ...rows].map(row => row.join(',')).join('\r\n') + '\r\n';
}

export async function renderIncidentWorkbook(records, rows, period) {
  const workbook = new ExcelJS.Workbook();
  const summary = workbook.addWorksheet('Summary');
  const incidents = workbook.addWorksheet('Incident Records', { views: [{ state: 'frozen', ySplit: 1 }] });
  summary.columns = [{ header: 'Metric', width: 37 }, { header: 'Value', width: 34 }];
  incidents.columns = columns.map(column => ({ ...column }));
  incidents.autoFilter = 'A1:E1';
  incidents.addRows(rows);

  let archived = 0;
  let responseTotal = 0;
  let responseCount = 0;
  for (const { pdf_archived, response_time_seconds } of records) {
    if (pdf_archived) archived++;
    if (response_time_seconds !== null) {
      responseTotal += response_time_seconds;
      responseCount++;
    }
  }
  summary.addRows([
    ['Selected period', period],
    ['Time zone', 'Asia/Manila'],
    ['Incident records', records.length],
    ['Archived PDFs', archived],
    ['Average response time (seconds)', responseCount ? responseTotal / responseCount : null],
  ]);
  summary.getCell('B6').numFmt = '0.00';
  for (const sheet of [summary, incidents]) {
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4A34' } };
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
