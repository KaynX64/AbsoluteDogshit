# DT-02 · AdminConsole.tsx

[Desktop slice index](../CODESLICE.md)

## DT-02 · desktop/src/features/admin/AdminConsole.tsx

Presentation: `HealthProfileEditor.tsx`, `ActiveAccounts.tsx`, `ArchivedAccounts.tsx`, `AuditPanels.tsx`, `DatabaseStudio.tsx`. The controller owns account edits, permissions, and request state. Terminal navigation follows the live admin grant.

`ActiveAccounts.tsx` derives its account totals from the filtered list passed by the controller. `ArchivedAccounts.tsx` uses its own search, role and date filters and sort order. Its custom range includes both selected days in the desktop's local time zone. Both tabs use `AccountRoleFilter.tsx`.

The account editor shows a read-only Qualified Responder badge. Applications and appointments are managed in the shared qualification workspace.

The responder card leaves 20px below it. Password overrides show a live checklist using the shared server password policy; Force reset stays disabled until the trimmed candidate meets the requirements. The password field has a Show/Hide toggle and a Caps Lock warning; visibility resets when opening an account or completing a reset.

Admin archetype buttons and permission cards use theme-aware surfaces, text and selection colors, matching account creation.

Anchor commit: `da7e5a8`; ranges include working-tree changes. The account workspace uses compact heading/tab chrome and labelled dropdown filters; the shared controller retains ownership of filter state.

The render wrapper lets the desktop record views share the shell's available height. Database Studio, account lists, audit tables, and the incident list scroll within their own regions.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-95 | — | Imports and declarations |
| 2 | 96-200 | export default function | export default function |
| 3 | 201-233 | const fetchUsers | const fetchUsers |
| 4 | 234-309 | const fetchMyPermissions | const fetchMyPermissions |
| 5 | 310-514 | const viewFetch | const viewFetch |
| 6 | 515-550 | const handleArchiveUser | const handleArchiveUser |
| 7 | 551-678 | const handleOpenEditModal | const handleOpenEditModal |
| 8 | 679-804 | const handleSaveUserProfile | const handleSaveUserProfile |
| 9 | 805-839 | const handleAdminResetPassword | const handleAdminResetPassword |
| 10 | 840-1063 | const fetchDbTables | const fetchDbTables |
| 11 | 1064-1092 | <ActiveAccounts | <ActiveAccounts |
| 12 | 1093-1116 | <ArchivedAccounts | <ArchivedAccounts |
| 13 | 1117-1381 | <AuditPanels | <AuditPanels |
| 14 | 1382-1759 | <DatabaseStudio | <DatabaseStudio |
| 15 | 1760-1982 | <StaffAnalyticsPermissions | <StaffAnalyticsPermissions |
| 16 | 1983-2316 | <HealthProfileEditor | <HealthProfileEditor |
