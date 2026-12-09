# DT-06 · AnalyticsDashboard.tsx

[Desktop slice index](../CODESLICE.md)

## DT-06 · desktop/src/features/analytics/AnalyticsDashboard.tsx
**LOC:** 312 · **Role:** Scoped desktop analytics for Doctor, Dentist, Nurse, and authorized Admin consoles.
**API surface:** GET /api/analytics/summary, /by-department, /report-access, /export/excel, and /export/pdf. Excel and PDF requests accept categories, calendar periods, and inclusive date ranges.
**Feature modules:** `analytics/tabs/` owns the section panels and drill-downs. `analytics/Charts.tsx` owns shared charts and exact-value tables. `analytics/data.ts` owns snapshot types and formatting. `analytics/PrintReport.tsx` renders the authorized print snapshot. `analytics/dashboard.css` owns the shared styles; its `--an-base` fluid root font (clamp on `vw`) plus em-relative sizes makes fonts, spacing and charts scale with the window/resolution.

| # | Lines | Anchor | Description |
|---|---|---|---|
| 1 | 1-26 | import PrintReport | Imports and export category and period definitions |
| 2 | 27-72 | const clearAccess | Scoped tab and report state, request refs, and access-denied cleanup |
| 3 | 73-103 | const refresh | Summary request and transient failure recovery |
| 4 | 104-133 | afterprint | Lifecycle cleanup, permission refresh on focus, and tab focus recovery |
| 5 | 134-213 | function submitExport | Report filters, downloads, and live permission check for printing |
| 6 | 214-284 | an-header | Toolbar and export dialog with date range validation |
| 7 | 285-312 | Analytics sections | Freshness, errors, visible tabs, and authorized print portal |
