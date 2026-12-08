# Massive development seed

This fixture is for an isolated local development installation. It adds **503 synthetic accounts** alongside any existing local data, including **343 students** and **453 patient accounts** across the student, faculty, and non-teaching roles. The first load uses the database date to place past and upcoming activity, today's queue, and stock expiry windows. All uploaded PDFs carry a visible training label.

## Load it on Windows

1. Start the local MySQL and MinIO services and configure `server/.env` as described in the [server setup](../docs/agent-guidance/AGENTS-01.md#bootstrap-a-dev-machine-order-matters). Use `NODE_ENV=development`, the local database and bucket, and the same encryption key and salt that the API uses.
2. With the base schema loaded and server npm dependencies installed, run `.\setup-local-api.bat -SetupOnly` from the repository root to apply pending migrations if needed.
3. Run `.\SeedStuff\seed-massive.bat` and enter a shared development password at the masked prompt. Use at least 12 characters, or use at least 8 characters with a mix of at least three types (uppercase letters, lowercase letters, numbers, and symbols). Avoid common passwords and stay within 72 bytes. From PowerShell, you can also run `.\SeedStuff\seed-massive.ps1`.
4. Wait until the script prints `Loaded 503 synthetic accounts, 523 appointments, and 150 linked PDFs.` on a fresh import. The batch launcher pauses on failure so you can read the error above the exit code. If the password fails a check, the loader reports the rule that failed before it connects to MySQL.
5. Start the API and sign in with `ADM01_ms@psu.edu.ph` using the password you entered. In the desktop admin's account list, search for `_ms@psu.edu.ph` to find the fixture accounts. The desktop must connect to the local API that uses the database in `server/.env`.

`MassiveSeed.sql` supplies the roster. The loader assigns roles, adds related records, encrypts clinical fields using the local vault, and uploads documents. Import the SQL directly only if you want the roster with password sign-in disabled. Running the launcher afterward completes the import.

If you already loaded a 500-account version, run the launcher again. It updates the roster to the current addresses, keeps existing IDs and linked records, and adds the three student accounts with their profiles and visits. An existing account with a planned address blocks the upgrade so you can resolve the collision in your development database.

Subsequent runs change the massive fixture's shared password and invalidate prior sessions. The repository's `reset-development-password.bat` resets all recognized fixtures, including this roster. Teammates using their own databases can choose their own passwords. The latest reset applies if teammates share a database.

## Example logins

| Account | Role | Client |
| --- | --- | --- |
| `ADM01_ms@psu.edu.ph` | Super Admin | Desktop |
| `ADM04_ms@psu.edu.ph` | Limited admin with operations and pharmacy analytics | Desktop |
| `DOC01_ms@psu.edu.ph` | Doctor and responder application reviewer | Desktop |
| `DEN01_ms@psu.edu.ph` | Dentist and responder application reviewer | Desktop |
| `NUR01_ms@psu.edu.ph` | Nurse and responder application reviewer | Desktop |
| `ER01_ms@psu.edu.ph` | Emergency responder with an active simulated appointment | Desktop or mobile |
| `24LN0001_ms@psu.edu.ph` | Student | Mobile password sign-in |
| `24LN0940_ms@psu.edu.ph` | Nursing student with a practicum health review | Mobile password sign-in |
| `24LN0617_ms@psu.edu.ph` | IT student with a consultation for nasal allergy symptoms | Mobile password sign-in |
| `24LN0696_ms@psu.edu.ph` | Civil engineering student with a sports injury follow-up | Mobile password sign-in |
| `FAC0001_ms@psu.edu.ph` | Faculty | Mobile password sign-in |
| `NT0001_ms@psu.edu.ph` | Non-teaching staff patient | Mobile password sign-in |

Use these synthetic contact details for password sign-in and local testing. Mobile numbers follow the Philippine `09` format. Route email tests to a capture service and avoid dialing fixture numbers. Some patient accounts intentionally have revoked consent so the team can exercise that workflow.

## Data included

- 343 students, 55 faculty members, 55 non-teaching employees, 13 nurses, 12 doctors, eight dentists, 12 responders, and five administrators.
- Patient profiles with account mobile numbers, named emergency contacts and their mobile numbers, immunization histories, allergies, chronic conditions, blood types, ages, and measurements.
- 523 appointments, 12 live queue tickets, 403 encounters, 2,015 vital measurements, and 80 encrypted dental charts.
- A 12-item formulary, 36 stock lots, receiving and dispensing movements, interaction examples, 72 prescriptions, and 32 clearance records.
- 32 responder applications with reviews, approvals, appointments, notices, and training evidence. There are 24 SOS alerts, 14 filed incident reports, and three report drafts.
- 150 downloadable PDFs covering responder evidence, encounter notes, prescriptions, approved clearances, and incident reports. The prescription and clearance PDFs link to the configured development API's verification endpoint. The [sample packet](DocumentExamples.pdf) shows the five document types with example QR codes.
- Example PHI access and offline replay outcomes. Push registrations and public OAuth identities are left for each developer to configure if needed. The loader keeps the existing responder enforcement setting.
