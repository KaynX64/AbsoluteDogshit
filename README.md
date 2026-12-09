<div align="center">
<img src="desktop/src/assets/valetudo_logo.png" alt="LeoVital HealthLink logo" width="112">

# 🩺 LeoVital HealthLink

**Campus clinic management for Pangasinan State University**

[![Electron](https://img.shields.io/badge/Electron-Staff_Console-254D3C?style=flat-square&logo=electron&logoColor=white)](desktop/README.md)
[![Flutter](https://img.shields.io/badge/Flutter-Mobile_App-02569B?style=flat-square&logo=flutter&logoColor=white)](mobile/README.md)
[![Node.js](https://img.shields.io/badge/Node.js-API-339933?style=flat-square&logo=nodedotjs&logoColor=white)](server/AGENTS.md)
[![License](https://img.shields.io/badge/License-GPL_v2.0-5C695E?style=flat-square)](LICENSE)

[✨ Features](#-key-features) · [🏗️ Architecture](#-architecture) · [🚀 Getting started](#-getting-started) · [📡 API](#-api-endpoints) · [🧪 Testing](#-testing)

</div>

---

## 📖 Overview

**LeoVital HealthLink** connects students and employees with clinic staff and emergency responders. Patients and responders use the **LeoVital HealthLink** Flutter app. Staff use the Electron console for care and administration.

## ✨ Key features

| Area | Workflow |
| --- | --- |
| 📅 **Patient portal** | Book a consultation, track a queue ticket, show a QR health pass, and retrieve issued documents. |
| 🩺 **Clinical care** | Check in appointments and walk-ins, record triage measurements, review medical history, and document consultations and dental care. |
| 💊 **Prescriptions and inventory** | Issue prescriptions and clearances, verify documents by QR, and track clinic stock by batch. Clinic dispensing draws from eligible stock by earliest expiry. |
| 🚨 **Emergency response** | Send a location-based SOS, notify eligible responders, track the incident, and file official reports in the desktop console. |
| 🔄 **Offline support** | Desktop caches supported clinic data in encrypted SQLite and replays queued changes on reconnect. Mobile queues eligible SOS requests for retry. |
| 📊 **Administration** | Manage accounts, roles and grants, review audit logs and scoped analytics, and inspect server health. |

## 🏗️ Architecture

```mermaid
flowchart LR
    Mobile["LeoVital mobile app"] -->|"HTTPS and Socket.IO"| API["Express API :5000"]
    Desktop["LeoVital staff console"] -->|"HTTPS and Socket.IO"| API
    Desktop --- Local[("Encrypted SQLite")]
    API --> SQL[("MySQL")]
    API --> Cache[("Redis")]
    API --> Storage[("MinIO / S3")]
    API --> Notify["SMTP and Firebase"]
```

The API applies clinical rules and access checks. It stores records in MySQL and files in MinIO or S3. Redis supports caching and session controls. [Codebase overview](docs/architecture/CODEBASE-OVERVIEW.md)

## 📂 Repository Structure

Selected folders and entry points are shown below.

```text
LeoVital/                                       # Project repository
├── desktop/                                    # Electron clinic staff console
│   ├── AGENTS-parts/                           # Staff console development guidance
│   ├── docs/                                   # Console layout, workflows, and source maps
│   │   └── codeslice/                          # Line-range maps for desktop source files
│   ├── electron/                               # Main process, preload, and offline storage
│   │   └── offline/                            # Encrypted SQLite, mutation queue, and IPC
│   ├── public/                                 # Static desktop assets
│   │   └── licenses/                           # Bundled font and icon licenses
│   ├── src/                                    # React and TypeScript renderer
│   │   ├── app/                                # Sign-in, navigation, and session shell
│   │   ├── assets/                             # Project logo and Windows app icon
│   │   ├── config/                             # Renderer API configuration
│   │   ├── features/                           # Clinic and admin workspaces
│   │   │   ├── admin/                          # Account, audit, and system administration
│   │   │   ├── analytics/                      # Reports, charts, and analytics dashboard
│   │   │   │   └── tabs/                       # Overview, campus, clinical, and pharmacy views
│   │   │   ├── appointments/                   # QR scanning and triage entry
│   │   │   ├── consultations/                  # Clinician workspace, encounter editor, and history
│   │   │   ├── documents/                      # Prescribing, signatures, and document review
│   │   │   ├── emergency/                      # SOS console and incident reports
│   │   │   ├── inventory/                      # Stock, inventory logs, and alerts
│   │   │   └── nurse/                          # Nurse station and expected arrivals
│   │   ├── img_icons/                          # Bundled fonts and Material Symbols
│   │   ├── pages/                              # Placeholder directory for pages
│   │   ├── platform/                           # Realtime and offline sync
│   │   │   ├── connectivity/                   # Server reachability checks
│   │   │   ├── offline/                        # Cache bootstrap, queued writes, and replay
│   │   │   └── realtime/                       # Socket.IO client and window identity
│   │   ├── shared/                             # Components and styles shared by workspaces
│   │   │   └── ui/                             # Dialogs, icons, and other UI primitives
│   │   └── theme/                              # Appearance presets, tokens, and theme provider
│   ├── tests/                                  # Desktop unit and integration tests
│   │   └── smoke/                              # Packaged app and workflow smoke checks
│   └── app-config.json                         # API origin for the desktop build
├── docs/                                       # Project documentation index and guides
│   ├── agent-guidance/                         # Cross-module guidance and OAuth preflight
│   ├── architecture/                           # Codebase overview
│   └── history/                                # Reviews and Stage1 documentation
│       └── stage1/                             # Historical README parts
├── mobile/                                     # Flutter patient and responder app
│   ├── android/                                # Android platform project and Gradle setup
│   │   ├── app/                                # Android application module and build settings
│   │   │   └── src/                            # Android source sets and resources
│   │   │       ├── debug/                      # Debug Android manifest
│   │   │       ├── main/                       # Shared Android manifest, code, and resources
│   │   │       │   ├── kotlin/                 # Kotlin source root
│   │   │       │   │   └── com/                # Start of the reverse-domain package path
│   │   │       │   │       └── psu/            # PSU namespace
│   │   │       │   │           └── valetudo/   # Android package namespace
│   │   │       │   │               └── mobile/  # Android MainActivity
│   │   │       │   └── res/                    # Android launcher, splash, sound, and theme resources
│   │   │       │       ├── drawable/           # Default splash and launch drawables
│   │   │       │       ├── drawable-nodpi/     # Splash logo without density scaling
│   │   │       │       ├── drawable-v21/       # Launch background for Android API 21+
│   │   │       │       ├── mipmap-anydpi-v26/  # Adaptive launcher icons for Android API 26+
│   │   │       │       ├── mipmap-hdpi/        # High-density launcher icons
│   │   │       │       ├── mipmap-mdpi/        # Medium-density launcher icons
│   │   │       │       ├── mipmap-xhdpi/       # Extra-high-density launcher icons
│   │   │       │       ├── mipmap-xxhdpi/      # Double-extra-high-density launcher icons
│   │   │       │       ├── mipmap-xxxhdpi/     # Triple-extra-high-density launcher icon
│   │   │       │       ├── raw/                # Android emergency alert sound
│   │   │       │       ├── values/             # Default colors and styles
│   │   │       │       └── values-night/       # Dark-mode launch styles
│   │   │       └── profile/                    # Profile-mode Android manifest
│   │   └── gradle/                             # Gradle wrapper configuration
│   │       └── wrapper/                        # Pinned Gradle distribution settings
│   ├── assets/                                 # Flutter logo and emergency alert audio
│   ├── docs/                                   # Mobile performance and profiling
│   ├── ios/                                    # iOS platform project
│   │   ├── Flutter/                            # Flutter iOS build configuration
│   │   ├── Runner/                             # iOS app host and resources
│   │   │   ├── Assets.xcassets/                # iOS app icons and launch images
│   │   │   │   ├── AppIcon.appiconset/         # iOS app icon sizes
│   │   │   │   └── LaunchImage.imageset/       # iOS launch image sizes
│   │   │   └── Base.lproj/                     # iOS main and launch storyboards
│   │   ├── Runner.xcodeproj/                   # Xcode project for the iOS host
│   │   │   ├── project.xcworkspace/            # Workspace embedded in the iOS project
│   │   │   │   └── xcshareddata/               # Shared settings for the embedded workspace
│   │   │   └── xcshareddata/                   # Shared iOS project configuration
│   │   │       └── xcschemes/                  # Shared iOS build and run scheme
│   │   ├── Runner.xcworkspace/                 # Workspace for the iOS app
│   │   │   └── xcshareddata/                   # Shared settings for the app workspace
│   │   └── RunnerTests/                        # Native iOS runner tests
│   ├── lib/                                    # Dart application code
│   │   ├── config/                             # REST and realtime API origin
│   │   ├── models/                             # Prescription and responder record models
│   │   ├── screens/                            # Patient portal and responder views
│   │   │   ├── AGENTS-parts/                   # Mobile screen development guidance
│   │   │   └── codeslice/                      # Line-range maps for mobile source files
│   │   │       └── MB-01-PatientPortalScreen-parts/  # Split patient portal source map
│   │   ├── services/                           # Session, connectivity, and SOS delivery
│   │   ├── theme/                              # Account appearance and color palettes
│   │   ├── utils/                              # Responsive layout helpers
│   │   └── widgets/                            # Shared controls and Responder Hub
│   ├── linux/                                  # Linux platform project
│   │   ├── flutter/                            # Flutter Linux build and plugin wiring
│   │   └── runner/                             # Native Linux application host
│   ├── macos/                                  # macOS platform project
│   │   ├── Flutter/                            # Flutter macOS build and plugin wiring
│   │   ├── Runner/                             # Native macOS app host and resources
│   │   │   ├── Assets.xcassets/                # macOS app image catalog
│   │   │   │   └── AppIcon.appiconset/         # macOS app icon sizes
│   │   │   ├── Base.lproj/                     # Default macOS main menu
│   │   │   └── Configs/                        # macOS app metadata and build settings
│   │   ├── Runner.xcodeproj/                   # Xcode project for the macOS host
│   │   │   ├── project.xcworkspace/            # Workspace embedded in the macOS project
│   │   │   │   └── xcshareddata/               # Shared checks for the embedded workspace
│   │   │   └── xcshareddata/                   # Shared macOS project configuration
│   │   │       └── xcschemes/                  # Shared macOS build and run scheme
│   │   ├── Runner.xcworkspace/                 # Workspace for the macOS app
│   │   │   └── xcshareddata/                   # Shared checks for the app workspace
│   │   └── RunnerTests/                        # Native macOS runner tests
│   ├── test/                                   # Flutter tests
│   ├── web/                                    # Flutter web entry page and manifest
│   │   └── icons/                              # Web app icons and maskable variants
│   └── windows/                                # Windows platform project
│       ├── flutter/                            # Flutter Windows build and plugin wiring
│       └── runner/                             # Native Windows application host
│           └── resources/                      # Windows executable icon
├── scripts/                                    # Repository verification utilities
├── server/                                     # Express API and Socket.IO server
│   ├── .postman/                               # Postman workspace resource registration
│   ├── AGENTS-parts/                           # Backend development and operations guidance
│   ├── docs/                                   # Backend reference guides
│   │   ├── migrations/                         # Migration plans and catalog
│   │   ├── reviews/                            # Backend reviews and performance results
│   │   └── workflows/                          # Clinical and responder workflows
│   ├── postman/                                # Postman workspace files
│   │   └── globals/                            # Workspace-level Postman globals
│   ├── public/                                 # Public QR document verification page
│   ├── scripts/                                # Migration, maintenance, and PDF fixture scripts
│   ├── server/                                 # Legacy nested server directory
│   │   └── certs/                              # Legacy certificate path outside runtime configuration
│   ├── src/                                    # Backend entry points, routes, and domain code
│   │   ├── admin/                              # Account and access administration
│   │   │   └── accounts/                       # Account, role, grant, and profile changes
│   │   ├── analytics/                          # Scoped analytics queries and summaries
│   │   │   └── reports/                        # CSV, Excel, and PDF export rendering
│   │   ├── appointments/                       # Queue rules, encounter validation, and history
│   │   ├── auth/                               # Sign-in, session checks, and download tokens
│   │   ├── bootstrap/                          # Startup, shutdown, supervision, and diagnostics
│   │   ├── config/                             # Booking, rate-limit, and server policy
│   │   ├── db/                                 # MySQL pool and migrations
│   │   │   └── migrations/                     # Versioned MySQL schema updates
│   │   ├── documents/                          # Clinical document workflows and PDF recovery
│   │   │   ├── generation/                     # Document generation and object-storage writes
│   │   │   ├── pdf/                            # Shared PDF rendering helpers
│   │   │   │   └── templates/                  # Prescription, clearance, and incident layouts
│   │   │   ├── prescriptions/                  # Prescription review, issuance, expiry, and cancellation
│   │   │   └── signing/                        # Clinician eligibility and signature storage
│   │   ├── emergency/                          # SOS dispatch, responder access, and incident filing
│   │   ├── inventory/                          # Formulary, stock movements, and pharmacy analytics
│   │   ├── middleware/                         # Role, permission, and consent checks
│   │   ├── realtime/                           # Socket.IO access, rooms, and connected sessions
│   │   ├── routes/                             # Feature endpoints
│   │   │   ├── admin/                          # Account, audit, policy, and diagnostics endpoints
│   │   │   │   ├── databaseStudio/             # Database Studio reads, writes, and table access
│   │   │   │   └── userUpdates/                # Account profile and role update endpoints
│   │   │   ├── AGENTS-parts/                   # API routing and handler guidance
│   │   │   ├── analytics/                      # Dashboard and report export endpoints
│   │   │   ├── appointments/                   # Booking, queue, intake, and encounter endpoints
│   │   │   │   ├── booking/                    # Availability, appointment creation, and cancellation
│   │   │   │   └── intake/                     # Booked check-in, walk-ins, and patient lookup
│   │   │   ├── documents/                      # Clinical files, signing workflows, and PDF routes
│   │   │   │   ├── prescriptions/              # Prescription issuance, history, and cancellation routes
│   │   │   │   └── verification/               # Public and protected document verification routes
│   │   │   ├── emergency/                      # SOS, active alerts, and responder history endpoints
│   │   │   │   └── incidentReports/            # Pending, filed, and archived incident report routes
│   │   │   ├── inventory/                      # Formulary, receiving, and stock endpoints
│   │   │   ├── profile/                        # Patient profile, health data, and preferences endpoints
│   │   │   └── sync/                           # Workstation cache bootstrap and replay endpoints
│   │   ├── sync/                               # Offline checkpoint, replay, and conflict handling
│   │   ├── utils/                              # Encryption, auditing, and shared service clients
│   │   ├── workers/                            # Scheduled jobs
│   │   └── app.js                              # Express middleware and route mounts
│   ├── tests/                                  # API and domain tests
│   │   └── fixtures/                           # Shared prescribing test data
│   └── schema.sql                              # Fresh MySQL schema
├── AGENTS.md                                   # Agent guidance entry point
├── docker-compose.yml                          # Local MySQL, Redis, and MinIO
└── README.md                                   # Project setup and overview
```

## 🚀 Getting started

Install **Node.js 22+** with npm, Docker Compose, OpenSSL, and a MySQL client. For mobile, use Android tools and a Flutter SDK compatible with [`mobile/pubspec.yaml`](mobile/pubspec.yaml).

### ⚙️ 1. Start the infrastructure and API

From the repository root, start the local services and create the server's environment file if it does not already exist.

```powershell
docker compose up -d
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
```

Configure `server/.env` and generate the TLS certificate. For production, provision separate API and migration database accounts and follow the [migration 022 rollout](server/docs/migrations/PRODUCTION-SECURITY.md). Use `server/schema.sql` for an empty database and `npm run migrate` from `server/` for an existing one. [Server bootstrap](docs/agent-guidance/AGENTS-01.md#bootstrap-a-dev-machine-order-matters) · [Initial administrator](server/docs/migrations/MIGRATION-PLAN.md#initial-administrator) · [Migrations](server/docs/migrations/MIGRATION-PLAN.md)

```powershell
Set-Location server
npm install
npm run dev
```

The API defaults to `https://localhost:5000`. `GET /api/ping` should return `ok: true`. [Development certificate setup](docs/agent-guidance/AGENTS-01.md#bootstrap-a-dev-machine-order-matters)

#### Use `npm start` on a Windows development machine

With local MySQL running, the base schema loaded, and the API environment, TLS files and npm dependencies set up, run this from the repository root.

```powershell
.\setup-local-api.bat
```

The script uses `MYSQL_ROOT_PASSWORD` from the repository-root `.env` to create `valetudo_app` for the API's MySQL client address and apply any pending local migrations. It saves the generated runtime password in `server/.env` and launches `npm start`. Rerunning setup verifies existing credentials without rotating the password. Add `-SetupOnly` to configure and verify the database without starting the API.

After setup, run `.\runserver.bat` from the repository root to start the configured API. The launcher waits 20 seconds after each failed attempt and tries again. It exits after a clean shutdown.

### 🖥️ 2. Run the desktop console

From the repository root, check `apiBaseUrl` in [`desktop/app-config.json`](desktop/app-config.json) and run the console.

```powershell
Set-Location desktop
npm install
npm run dev
```

Use `npm run dist` from `desktop/` to build the Windows installer with the configured API URL. [Desktop packaging](desktop/README.md)

### 📱 3. Run the mobile app

For Android, add your test Firebase project's `google-services.json` to `mobile/android/app/` before building. A phone on the same network can use `flutter run` with the default LAN address and the [local development CA](mobile/README.md#configure-and-run). For the standard Android emulator, pass its API address as shown below. [Firebase setup](mobile/AGENTS.md#firebase)

```powershell
Set-Location mobile
flutter pub get
flutter run --dart-define=API_BASE_URL=https://10.0.2.2:5000
```

[Mobile release builds and device setup](mobile/README.md) · [Mobile OAuth preflight](docs/agent-guidance/MOBILE-OAUTH-PREFLIGHT.md)

## Daily MySQL and MinIO backups

Set unique MySQL root, Redis and MinIO credentials in the ignored Compose `.env` (`MYSQL_ROOT_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`). Existing volumes retain their provisioned identities. Rotate their credentials in the services before switching environment values.

On a recovery machine generate an RSA recipient certificate and private key. Keep the private key in a separate recovery vault. Copy only the public certificate to the backup host and set `BACKUP_RECIPIENT_CERT` in the Compose environment to its path.

```sh
openssl req -x509 -newkey rsa:3072 -keyout backup-recovery.pem -out backup-recipient.crt -days 3650 -subj "/CN=HealthLink backup recovery"
```

The restore commands take an unlocked recovery key in a restricted temporary file. Retain old recovery keys while backups encrypted to them exist. Protect or re-encrypt existing plaintext backups under the site's retention policy.

With the default local Compose database and MinIO addresses, both `npm start` and `npm run dev` check for the backup scheduler in the background after the API starts. If the scheduler is absent or stopped and both storage containers are running, the API starts it. Docker errors appear in the server log while the API stays available. Set `BACKUP_AUTO_START=false` in `server/.env` to manage scheduler startup manually and keep terminal status. With `NODE_ENV=production`, run and monitor the backup scheduler independently through Docker Compose.

The local API terminal shows the next scheduled backup and live progress for scheduled backups and one-off Compose runs. Look for `[backup]` lines for the MySQL readiness check, export, MinIO copy, archive verification, and the outcome. The scheduler keeps running in Docker after the API stops.

To start the scheduler with the stack, run `docker compose --profile backup up -d --build`. If MySQL and MinIO are already running, `docker compose --profile backup up -d --build --no-deps backup` updates the scheduler alone. Use that command after adding the recovery certificate to an installation running the older plaintext scheduler. The first backup is due immediately. After a successful run, the next is due 24 hours after that run started. Docker persists the schedule, so an overdue backup runs after restart. Each run gives MySQL about a minute to accept a connection to the configured database before trying the export. Failed scheduled runs retry after five minutes.

```powershell
docker compose --profile backup logs --tail 20 backup
docker compose run --rm --no-deps backup once
```

The backup contains a transactional dump of the HealthLink database and the current files from the configured MinIO bucket. Each completed run publishes an AES-256-GCM encrypted `valetudo-backup.tar.gz.cms` and `SHA256SUMS` under a timestamped folder in the Git-ignored `backups/` directory. The archive contains `mysql.sql`, `minio/`, and `manifest.txt`. Pause the API and other writers throughout a capture when the database and files need to reflect the same quiet period.

Set `BACKUP_DIR` in the Compose environment to choose the host destination. If you customized `S3_BUCKET` or `S3_REGION` in `server/.env`, set the same values in the Compose environment. Completed backups remain until an operator removes them. Store clinic backups on encrypted, access-controlled storage and keep the original `ENCRYPTION_KEY` and `ENCRYPTION_SALT` separately for recovery. [Checksum verification and isolated restore steps](scripts/backup/RESTORE.md)

## 📡 API endpoints

The REST API is mounted under `/api`. Protected endpoints use a Bearer JWT and enforce the applicable consent, role, grant, and record-access rules.

| Method | Endpoint | Use |
| --- | --- | --- |
| GET | `/api/ping` | Check whether the listener is reachable. |
| POST | `/api/auth/login` | Sign in with a password and an assigned desktop staff role. |
| POST | `/api/auth/mobile/google` | Exchange a verified PSU Google ID token for a HealthLink session. |
| POST | `/api/auth/mobile/password` | Sign in on mobile with an active account's HealthLink password. |
| GET | `/api/appointments/slots` | Read a practitioner's availability for a clinic date. |
| POST | `/api/appointments` | Book a consultation. |
| POST | `/api/appointments/:id/checkin` | Check in a booked patient. |
| GET | `/api/documents/verify/:qrToken` | Check the status of a document using its public QR token. |
| POST | `/api/emergency/sos/requests` | Submit a location-based SOS with a retry identifier. |
| GET | `/api/analytics/summary` | Read analytics within the caller's scopes. |

[Server route map](server/src/routes/AGENTS.md)

## Appointment email

LeoVital sends booking confirmations, reminders, and cancellation notices to the email address on the patient’s account. Configure SMTP with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_PASS` in the ignored `server/.env`. SMTP and Firebase use separate credentials.

Super Admins can set reminder timing under **Admin Console → Server Policy → Appointment reminders**. Use **Send a test email** to choose a sample template and enter its recipient address. Sample emails use the appointment title in the subject and identify themselves as test emails in the message body. [Reminder and test email guide](server/src/config/SERVER-POLICY.md#appointment-reminders)

## 🧪 Testing

Run each command from its module directory.

| Module | Command |
| --- | --- |
| Server | `node --test` |
| Desktop | `npm test` |
| Mobile | `flutter test` |

### Manual SMTP test

With SMTP and `SMTP_TEST_RECIPIENTS` set in `server/.env`, run `node tests/smtp.manual.js` from `server/` to check the configuration without connecting. Run `node tests/smtp.manual.js --send` to send one plain test message per saved address with the subject `LeoVital | SMTP test` and see how many the SMTP server accepted.

### Synthetic clinic data

For the nine original fixture accounts with the shared password `Password123!`, load [schema.sql](server/schema.sql) into a fresh, isolated local MySQL database. Run `npm run migrate` from `server/`, then import [seedData.sql](server/seedData.sql) in that database. Migration 021 retires existing legacy credentials, so finish migrations before importing the shared-password fixture. On desktop, use `admin@psu.edu.ph`. On mobile, use `student@psu.edu.ph`.

To set or change the shared fixture password on Windows, set `NODE_ENV=development` in `server/.env` and point it at an isolated local MySQL database. With the base schema and migrations applied, run either command from the repository root.

```powershell
.\reset-development-password.bat
.\server\scripts\reset-development-password.ps1
```

Both scripts prompt for a password each time without echoing it. On an empty database, they load the standard fixture. On a seeded database, they set the password for active or password-disabled fixture accounts that are unarchived and have no linked Google identity. Use the new password on desktop as `admin@psu.edu.ph` or on mobile as `student@psu.edu.ph`.

From `server/`, set `CLINIC_FIXTURE_PASSWORD` in the current process and run `npm run seed:development -- --reset-password` to perform the same reset directly. The command without `--reset-password` loads the fixture or restores disabled passwords.

With `CLINIC_FIXTURE_PASSWORD` set, `npm run seed:clinic -- --development-fixture` adds six patients, appointments, two live queue tickets, medical and dental history, and inventory with low stock and near-expiry and expired lots. Sign in as `clinic-avery@example.invalid` for a waiting patient or `clinic-blair@example.invalid` for a dental consultation in progress. Use a fixture doctor, dentist, or nurse account for the corresponding staff views. Bookings and inventory dates are relative to the database date on the first run.

For a larger team database, run `.\SeedStuff\seed-massive.bat` from the repository root. It imports [MassiveSeed.sql](MassiveSeed.sql), adds 503 synthetic PSU-style accounts with patient profiles and clinic records, and generates and uploads linked PDFs to local MinIO. The launcher prompts for the shared password on each run. [Team setup and example logins](SeedStuff/README.md)

[MySQL-backed tests](server/docs/migrations/MIGRATION-PLAN.md#rehearsal-and-recovery) · [Packaged desktop checks](desktop/README.md#verification) · [Responder qualification fixture](server/docs/workflows/RESPONDER-QUALIFICATIONS.md#deployment-and-synthetic-scenarios)

#### Demo inventory

From `server/`, run `npm run seed:inventory -- --development-fixture` against your local development database. If several nurse accounts exist, set `INVENTORY_FIXTURE_NURSE_EMAIL` to the email of the active nurse account that should be recorded on the stock receipts.

The fixture adds Demo Paracetamol (100 available tablets in two lots), Demo Cetirizine (5 available tablets), and a lot of 12 expired oral rehydration packets. Rerunning the command keeps the existing fixture lots.

In **Inventory → Formulary master**, submit `demo paracetamol` with generic `paracetamol`, form `Tablet`, strength `250 mg`, and unit `pcs` to check duplicate handling. The form rejects it because Demo Paracetamol is already registered. Use **Stock-in** for deliveries that match the registered medicine and strength.

## 🔒 Privacy and security

The API uses HTTPS by default and enforces session, role, and consent checks. Selected clinical fields and the desktop offline database are encrypted. Keep secrets and patient data out of version control. [Project security guidance](docs/agent-guidance/AGENTS-02.md#security-invariants)

## 📄 License

LeoVital HealthLink is licensed under the [GNU General Public License v2.0](LICENSE).

[Documentation index](docs/README.md) · [Codebase overview](docs/architecture/CODEBASE-OVERVIEW.md) · [Historical Stage1 README](docs/history/stage1/README-01.md)
