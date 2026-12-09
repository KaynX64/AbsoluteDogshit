# DT-02 · AdminConsole.tsx

[Desktop slice index](../CODESLICE.md)

## DT-02 · desktop/src/features/admin/AdminConsole.tsx

Presentation: `HealthProfileEditor.tsx`, `ActiveAccounts.tsx`, `ArchivedAccounts.tsx`, `AuditPanels.tsx`, `DatabaseStudio.tsx`. The controller owns account edits, permissions, and request state. Terminal navigation follows the live admin grant.

`DatabaseStudio.tsx` opens `AccountImportDialog.tsx` and `AccountImportHistoryDialog.tsx`. Import and undo both refresh the account directory and the selected database table.

`ActiveAccounts.tsx` derives its account totals from the filtered list passed by the controller. `ArchivedAccounts.tsx` uses its own search, role and date filters and sort order. Its custom range includes both selected days in the desktop's local time zone. Both tabs use `AccountRoleFilter.tsx`.

The account editor shares `AccountResponderCard.tsx` with Add account. Authorized account managers save staff SOS access with the profile. The card displays automatic assignment for the Emergency Responder role and an On/Off switch for Doctor, Dentist and Nurse.

The responder card leaves 20px below it. Password overrides show a live checklist using the shared server password policy; Force reset stays disabled until the trimmed candidate meets the requirements. The password field has a Show/Hide toggle and a Caps Lock warning; visibility resets when opening an account or completing a reset.

Admin archetype buttons and permission cards use theme-aware surfaces, text and selection colors, matching account creation.

Anchor commit: `eaf209f`; ranges include working-tree changes. The account workspace uses compact heading/tab chrome and labelled dropdown filters; the shared controller retains ownership of filter state.

The render wrapper lets the desktop record views share the shell's available height. Database Studio, account lists, audit tables, and the incident list scroll within their own regions.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-96 | — | Imports and declarations |
| 2 | 97-202 | export default function | Controller state |
| 3 | 203-235 | const fetchUsers | Account directory |
| 4 | 236-318 | const fetchMyPermissions | Caller permissions and edit controls |
| 5 | 319-523 | const viewFetch | View requests and account filtering |
| 6 | 524-559 | const handleArchiveUser | Account archival |
| 7 | 560-689 | const handleOpenEditModal | Initialize the edit form and qualification draft |
| 8 | 690-814 | const handleSaveUserProfile | Save profile and any changed responder setting |
| 9 | 815-849 | const handleAdminResetPassword | Temporary password reset |
| 10 | 850-1073 | const fetchDbTables | Database Studio requests |
| 11 | 1074-1102 | <ActiveAccounts | Active accounts view |
| 12 | 1103-1126 | <ArchivedAccounts | Archived accounts view |
| 13 | 1127-1391 | <AuditPanels | Audit, telemetry and reports |
| 14 | 1392-1778 | <DatabaseStudio | Database Studio with CSV import and refresh, Add account and Edit account entry |
| 15 | 1779-2017 | <AccountResponderCard | Role profiles, admin grants and responder edit card |
| 16 | 2018-2351 | <HealthProfileEditor | Health profile and account credentials |
