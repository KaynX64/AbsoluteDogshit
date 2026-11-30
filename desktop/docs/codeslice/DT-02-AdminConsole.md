# DT-02 · AdminConsole.tsx

[Desktop slice index](../CODESLICE.md)

## DT-02 · desktop/src/features/admin/AdminConsole.tsx

Presentation: `HealthProfileEditor.tsx`, `ActiveAccounts.tsx`, `ArchivedAccounts.tsx`, `AuditPanels.tsx`, `DatabaseStudio.tsx`. The controller owns account edits, permissions, and request state. Terminal navigation follows the live admin grant.

The account editor shows a read-only Qualified Responder badge. Applications and appointments are managed in the shared qualification workspace.

The responder card leaves 20px below it. Password overrides show a live checklist using the shared server password policy; Force reset stays disabled until the trimmed candidate meets the requirements. The password field has a Show/Hide toggle and a Caps Lock warning; visibility resets when opening an account or completing a reset.

Admin archetype buttons and permission cards use theme-aware surfaces, text and selection colors, matching account creation.

Anchor commit: `da7e5a8`; ranges include working-tree changes. The account workspace uses compact heading/tab chrome and labelled dropdown filters; the shared controller retains ownership of filter state.

The render wrapper lets the desktop record views share the shell's available height. Database Studio, account lists, audit tables, and the incident list scroll within their own regions.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-95 | — | Imports and declarations |
| 2 | 96-196 | export default function | export default function |
| 3 | 197-229 | const fetchUsers | const fetchUsers |
| 4 | 230-305 | const fetchMyPermissions | const fetchMyPermissions |
| 5 | 306-485 | const viewFetch | const viewFetch |
| 6 | 486-521 | const handleArchiveUser | const handleArchiveUser |
| 7 | 522-649 | const handleOpenEditModal | const handleOpenEditModal |
| 8 | 650-775 | const handleSaveUserProfile | const handleSaveUserProfile |
| 9 | 776-810 | const handleAdminResetPassword | const handleAdminResetPassword |
| 10 | 811-1036 | const fetchDbTables | const fetchDbTables |
| 11 | 1037-1068 | <ActiveAccounts | <ActiveAccounts |
| 12 | 1069-1083 | <ArchivedAccounts | <ArchivedAccounts |
| 13 | 1084-1348 | <AuditPanels | <AuditPanels |
| 14 | 1349-1726 | <DatabaseStudio | <DatabaseStudio |
| 15 | 1727-1949 | <StaffAnalyticsPermissions | <StaffAnalyticsPermissions |
| 16 | 1950-2283 | <HealthProfileEditor | <HealthProfileEditor |
