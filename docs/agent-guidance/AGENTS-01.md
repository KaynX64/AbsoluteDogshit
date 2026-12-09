<!-- split from AGENTS.md — part 01 of 02 -->
# AGENTS.md — Valetudo HealthLink

Campus clinic management system (Pangasinan State University): appointments & queueing, EMR, e-prescriptions, dental charts, medicine inventory, emergency SOS, health passes, QR document verification. Philippine RA 10173 (Data Privacy Act) is a design constraint — treat any row containing patient data as PHI.

Monorepo with three deployables. No npm workspaces, no root scripts, no submodules — each module installs and runs from its own folder.

| Path | Stack | Role | Port |
|---|---|---|---|
| `server/` | Node ESM, Express 5, mysql2, Socket.IO, Redis, MinIO | REST + WSS API; all business logic; sole DB owner | 5000 (HTTPS) |
| `desktop/` | Electron 44, Vite 6, React 19, TypeScript | Clinic-staff console, Windows NSIS exe | 5173 (dev only) |
| `mobile/` | Flutter / Dart ^3.13.3 | Patient & responder app (Android primarily) | — |
| `docker-compose.yml` | MySQL 8, Redis 7, MinIO | Local infra | 3307 / 6379 / 9000–9001 |
| `server/schema.sql` | MySQL DDL | 43 base tables. The migration runner adds its ledger. | — |

Root `package.json` only pins shared tooling (concurrently, wait-on, electron). Read the module's own `AGENTS.md` before working in that module.

## How the parts talk

- All clients → `https://<host>:5000/api/...` (self-signed TLS) + Socket.IO (WSS) on the same port.
- Session JWTs last 24 hours and carry `roles[]` and `jti`. HTTP and Socket.IO check active account status. MySQL enforces the session version, live roles and single-session logout.
- Roles (seeded in `server/schema.sql`): `STUDENT`, `FACULTY`, `NON_TEACHING`, `NURSE`, `DOCTOR`, `DENTIST`, `EMERGENCY_RESPONDER`, `ADMIN`. A user may hold several.
- Realtime events (server → clients): `emergency:new_alert`, `emergency:status_change`, `emergency:incident_report_required`, `emergency:incident_reported`, `responder:status_changed`, `queue:updated`, `appointment:booked`, `appointment:cancelled`, `appointment:status_changed`, `prescription:status_changed`. Every authenticated socket joins its own `user:<id>` room for targeted delivery. `appointment:booked` is a global refresh signal with an empty object payload. The incident-report popup uses a per-desktop-window room so only the window that resolved an alert opens it. `join:responders` from old mobile builds is only acknowledged.
- Qualified Responder: time-limited appointments govern SOS access after roster cutover. Authorized account managers assign staff appointments when adding or editing accounts. Designated clinic reviewers decide applications and renewals. Community responders acknowledge reduced alerts. Staff appointments require a live clinical or emergency staff role. RESPONDERS_MANAGE grants oversight, reviewer designation and suspension or revocation. Legacy delivery remains available for eligible existing accounts during the staged migration. [Qualification workflow](../../server/docs/workflows/RESPONDER-QUALIFICATIONS.md)

## Bootstrap a dev machine (order matters)

1. Configure the root Compose `.env` with unique MySQL root, Redis and MinIO credentials as described in the [backup setup](../../README.md#daily-mysql-and-minio-backups), then run `docker compose up -d`. MySQL listens on host loopback port 3307.
2. Copy `server/.env.example` to `server/.env`. Set API crypto keys, a database account and application storage credentials. For production use a separate deployment job with DDL privileges to load the base schema and run `npm run migrate` with that job's DB_USER and DB_PASSWORD. Give the API its own non-root MySQL account with SELECT, INSERT, UPDATE and DELETE on the application database. Keep migration credentials and the Docker socket outside the API environment. Configure S3 credentials scoped to the clinic bucket. Development auto-migrates; production and supervised startup validate the migration ledger and audit head.

3. Create `server/certs/`, then generate the certificate and key used by the API and Electron development:
   `openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout server/certs/key.pem -out server/certs/cert.pem -subj "/CN=valetudo" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"` — append `,IP:<LAN-IP>` to the SAN list when other devices must reach the API.
4. Provision a new, empty database with `server/schema.sql`. The script drops and recreates tables, so use `npm run migrate` from `server/` for an existing installation. See the [migration rollout guide](../../server/docs/migrations/MIGRATION-PLAN.md).
5. From `server/`, run `npm install`. On a fresh database, create the [initial administrator](../../server/docs/migrations/MIGRATION-PLAN.md#initial-administrator) or load the [local development fixture](../../README.md#synthetic-clinic-data). Run `npm run dev`. Development startup applies pending migrations. Run migrations separately before production startup.
6. From `desktop/`, set `apiBaseUrl` in `app-config.json`, run `npm install`, then `npm run dev`.
7. From `mobile/`, run `flutter run` when the default API origin is reachable from the device. Pass `--dart-define=API_BASE_URL=…` for a different origin. Sign in with a HealthLink password or configure [PSU Google sign-in](../../mobile/README.md#psu-google-sign-in).

## Command cheat sheet

Use the optional Compose `backup` profile for the daily backup scheduler. See the [backup setup](../../README.md#daily-mysql-and-minio-backups).

| Module | Install | Run dev | Build | Test |
|---|---|---|---|---|
| server | `npm install` | `npm run dev` (nodemon) | — (`npm start` = run prod) | `node --test tests/<name>.test.js` |
| desktop | `npm install` | `npm run dev` | `npm run build`; `npm run dist` creates the installer under `release/` | `npm test`, `npm run test:smoke` |
| mobile | `flutter pub get` | `flutter run` | `flutter build apk --release` | `flutter test` |
