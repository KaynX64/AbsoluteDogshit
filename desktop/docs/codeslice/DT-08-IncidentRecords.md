# DT-08 · IncidentRecords.tsx

Desktop component slice map · [index](../CODESLICE.md) · base commit `93b4172` · check from repo root: `python3 scripts/verify_codeslice.py desktop/docs/codeslice .`

## DT-08 · desktop/src/features/emergency/IncidentRecords.tsx
**LOC:** 1028 · **Anchor commit:** working tree · **Role:** Admin archive with search, spreadsheet and ZIP downloads, and individual PDF actions
**Mounted by:** AdminConsole.tsx (activeTab === 'incidents')
**API surface:** GET /api/emergency/incident-reports?search= (L74) · GET /api/emergency/incident-reports/:reportId/pdf (L115) · GET /api/emergency/incident-reports/export and /export/preview via [IncidentExportDialog.tsx](../../src/features/emergency/IncidentExportDialog.tsx)
**Socket events:** on emergency:incident_reported -> refetch records (L100)
**State / key fields:** list (records, loading, error, search) · exportMode (spreadsheet, PDFs, or combined) · modal (selectedRecord, activeModalTab preview/details, previewPdfUrl, loadingPdf, pdfError) · actions (actionInProgressId, printIframeRef) · derived (stats useMemo: total, archivedMinIO, withTreatment, avgRespSec)

| # | Lines | Anchor | Description |
|---|-------|--------|-------------|
| 1 | 1-17 | useActionFeedback | imports for the dialogs, feedback, shared desktop events, API, theme and icons |
| 2 | 18-45 | export interface IncidentRecord | exported IncidentRecord type: reportId, incidentDetails, treatmentNotes, pdfAvailable/pdfS3Key, patient, alert |
| 3 | 46-66 | printIframeRef | archive list, export dialog, and PDF preview state |
| 4 | 67-90 | fetchRecords | fetchRecords: GET /api/emergency/incident-reports with optional search param; Bearer auth; error state |
| 5 | 91-107 | emergency:incident_reported | mount effect: initial fetchRecords; shared desktop socket; on emergency:incident_reported refetch |
| 6 | 108-120 | fetchPdfBlob | fetchPdfBlob: GET /api/emergency/incident-reports/:reportId/pdf as Blob (server-generated PDF) |
| 7 | 121-153 | handleView | handleView opens modal tab preview + loads blob URL; handleCloseModal revokes URL, resets state |
| 8 | 154-185 | handleSavePdf | handleSavePdf: reuse or fetch blob, anchor download as incident-report-IR####.pdf; delayed revoke |
| 9 | 186-241 | handlePrintPdf | handlePrintPdf: print via modal iframe or hidden 0x0 iframe; window.open fallback; 120s cleanup |
| 10 | 242-264 | formatDuration | stats useMemo: total, archivedMinIO, withTreatment, avgRespSec; formatDuration helper |
| 11 | 265-358 | Export All | page header with spreadsheet, PDF, combined download, and refresh actions |
| 12 | 359-409 | Total Incidents Documented | stats ribbon tiles: Total Incidents Documented, Archived in MinIO, Clinical Intervention, Avg Response |
| 13 | 410-481 | Search Records | search bar: Enter-to-search input, clear button, Search Records button; passes search to fetchRecords |
| 14 | 482-554 | No Incident Records Found | independently scrollable report list with loading, error, and empty states |
| 15 | 555-627 | Archived in MinIO | record card top row: IR-#### and SOS-#### badges, MinIO archive chip, resolved timestamp |
| 16 | 628-694 | Save PDF | card actions: View (handleView), Save PDF (handleSavePdf), Print (handlePrintPdf); isWorking disable |
| 17 | 695-770 | Incident Narrative | card details grid: patient col (name, ID, affiliation, phone), incident narrative clamp, responder meta |
| 18 | 771-823 | <Dialog | view modal using the shared native dialog, IR badge, patient title, resolved/documented-by meta |
| 19 | 824-922 | PDF Document | modal toolbar: PDF Document / Incident Summary tab pills, Save PDF, Print, close buttons |
| 20 | 923-960 | printIframeRef | preview tab: retrieving-PDF spinner, PDF error + Retry, blob-URL iframe (printIframeRef) |
| 21 | 961-996 | Dispatch & Resolution Timeline | details tab: Patient Identification grid; Dispatch & Resolution Timeline (SOS, ack, GPS) |
| 22 | 997-1028 | Incident Narrative & Findings | details tab: narrative + treatment blocks; modal and component close |
