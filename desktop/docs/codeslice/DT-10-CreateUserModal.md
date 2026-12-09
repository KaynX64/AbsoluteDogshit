# DT-10 · CreateUserModal.tsx

Desktop component slice map · [index](../CODESLICE.md) · base commit `93b4172` · check from repo root: `python3 scripts/verify_codeslice.py desktop/docs/codeslice .`

## DT-10 · desktop/src/features/admin/CreateUserModal.tsx
**LOC:** 746 · **Anchor commit:** `7233f1e` plus working-tree changes · **Role:** Admin create-user modal for role-specific fields, staff responder assignment and administrator grants
**Mounted by:** AdminConsole (users tab)
**API surface:** GET /api/admin/permissions (L140), POST /api/admin/users (L225)
**Socket events:** none
**State / key fields:** identity: firstName, lastName, email, phone, password, showPassword, isActive, roleCode · role-specific: studentNo/course/yearLevel, facultyNo, employeeNo, licenseNo, adminNo, specialty/department/position · campus: healthProfile · admin: adminArchetype(super/limited), adminPerms, permCatalog, callerIsSuper, callerPermCodes · responder: qualifiedResponder · ui: isSaving, feedback

| # | Lines | Anchor | Description |
|---|-------|--------|-------------|
| 1 | 1-20 | CreateUserModalProps | imports (theme, api config, Icon); props isOpen/onClose/onCreated |
| 2 | 21-33 | ROLE_OPTIONS | ROLE_OPTIONS: 8 role codes STUDENT..ADMIN |
| 3 | 34-50 | ADMIN_PERMISSION_CATALOG | Fallback grant catalog includes responder management, scoped analytics, incident records and Terminal |
| 4 | 51-66 | generateSecurePassword | Random 12-char password generator |
| 5 | 67-102 | export default function CreateUserModal | Identity, credentials, role-specific fields, admin grants, responder switch and feedback state |
| 6 | 103-168 | admin/permissions | Reset the draft and fetch the live grant catalog and caller's grants on open |
| 7 | 169-184 | togglePerm | Role and permission checks for the currently selected role and admin grants |
| 8 | 185-224 | handleSubmit | Validate identity, role requirements, and administrator assignment authority |
| 9 | 225-263 | onCreated | Submit the account and clinic responder selection together |
| 10 | 264-274 | sectionLabel | Field and section label styles |
| 11 | 275-300 | <Dialog | Dialog shell with a stationary header and one scrolling form body |
| 12 | 301-328 | Identity & contact | First name, last name, institutional email and phone |
| 13 | 329-383 | showPassword | Temporary password, visibility toggle and regeneration |
| 14 | 384-420 | Assigned RBAC role | Gate Administrator and Emergency Responder options and reset qualification on role changes |
| 15 | 421-443 | Role-specific details | Student number, course and year level |
| 16 | 444-483 | Faculty number | Faculty and non-teaching role profiles |
| 17 | 484-518 | Health profile (optional) | Sex, birth date and emergency contact inputs for campus accounts |
| 18 | 519-558 | isClinicStaff | Clinic and Emergency Responder staff fields, followed by Admin fields |
| 19 | 559-579 | admin-responder-card | Orange responder card shows automatic qualification or the clinic staff switch with an On or Off label |
| 20 | 580-712 | Admin archetype | Super and Limited Admin controls and permission checkboxes |
| 21 | 713-725 | feedback.text | Save feedback |
| 22 | 726-746 | Create account | Cancel and submit footer below the scroll body |
