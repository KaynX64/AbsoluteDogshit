# Versioned migration rollout

`src/db/migrate.js` runs the numbered migrations in `src/db/migrations/`. Run `npm run migrate` from `server/` to apply pending steps before deployment. Development startup uses the runner. Production and supervised startup verify the complete ledger and audit head with the runtime database identity. The existing DB-free `/api/ping` remains the liveness probe.

## Fresh and existing databases

Migration **016** adds `AUDIT_CHAIN_STATE` and seeds it from the latest committed audit entry. Stop every API process and job that writes the audit ledger before applying this migration. Save a database backup, migrate, and start only the new server. Startup checks that the state matches the ledger tail. Existing audit entries and their hash format carry forward.

For a phased rollout, start the new binary with `MIXED_LOAD_CONTROLS=false` to put the audit writer in service first. That setting retains live dashboard queries, skips admission control and uses the original budget of ten shared database connections. Rehearse the enabled configuration in staging, record the matched load results and restart with the flag enabled. The five-second dashboard freshness limit takes effect with the enabled configuration.

Prefer rolling back analytics or admission separately while retaining migration 016 and the new audit writer. Binaries reject ledger entries beyond their latest known migration. For an exact binary rollback, stop all writers, back up the current database, and have the database operator verify the target binary’s latest migration. Remove only newer ledger entries, starting with the latest. For example, rolling back from version 018 to version 016 removes entries 018 and 017 in that order. Retain the state table, every audit entry, and the responder qualification and reminder data. After running a build older than version 016, stop the old writers, verify continuity from the recorded head through the committed tail, reconcile the state row to that verified last ID and hash, and run the migration again. Investigate any discrepancy before resuming service.

`schema.sql` defines the current clean-install baseline. The numbered migrations preserve the upgrade history and are kept intact after deployment. Some table definitions intentionally appear in both because the upgrades also support installations that predate those tables. The MySQL rehearsal compares the upgraded foundation table definitions with a fresh install to catch drift.

- Provision a new, empty database using `schema.sql`, then run the migration command. The schema script drops and recreates tables and is reserved for fresh provisioning and disposable fixtures.
- Upgrade an existing database with the migration command. The runner checks the base tables, serializes migration sessions, and records each started and completed version in `SCHEMA_MIGRATIONS`. A failure reports the migration number and prevents the new process from listening.
- The responder and prescription-quantity steps save their backfill decisions before altering the schema. A pre-existing responder flag column is treated as already adopted so a legacy upgrade cannot overwrite an administrator's revocation. Inspect ambiguous partially upgraded installations against a known-good backup before making manual eligibility corrections.
- Migration 004 adds the appointment status and date index for queue reads. Rehearse its DDL on a staging copy with representative appointment volume.
- Migration 005 adds indexes for prescription issue dates and inventory movement dates. The pharmacy dashboard uses them for the rolling activity window.
- Migration 006 adds the View incident records permission to the catalog. Limited Admins receive archive access when a Super Admin grants it. Legacy full-access admins and explicit Super Admins continue to pass the archive gate.
- Migration 007 adds Operations, Clinical, Pharmacy, Headcount, and Export analytics permissions. Existing Limited Admins with View analytics receive Headcount once. Super Admins can grant additional analytics access in account settings. Deploy the server and desktop together because the analytics summary now returns scoped blocks.
- The clinical and pharmacy workflow refinement uses the existing grants. Surveillance and Dispensing are derived scopes. Deploy the server and desktop together for the nested summary changes. This refinement adds no migration.
- Migration 008 creates the staff analytics settings table. It leaves the table empty so nurses, doctors and dentists inherit their existing defaults. Apply migration 008 before serving analytics with the updated server.
- Migration 009 adds nullable PDF retry timestamps and pending-PDF indexes to prescriptions, clearances and incident reports. It leaves stored PDF keys intact. Allow the startup migration to finish before serving traffic with the updated server.
- Migration 010 adds the Terminal permission to the admin catalog. Existing grants carry forward. A Super Admin can opt Limited Admin accounts into diagnostics.
- Migration 011 rebuilds `LOCAL_SYNC_LOGS` when upgrading older schemas to remove submitted payloads and free-form errors. Mutation IDs, owners, statuses, and resulting record IDs carry forward. Rehearse the table copy and account for locks and disk space. Bring the updated server up before the updated desktop so legacy ownership checks and bounded replay are available. Historical database backups, replicas and logs follow their own retention policies.
- Migration 012 adds a unique installation ID and SOS mode to device tokens and a nullable location label to emergency alerts. Apply it before deploying the Android responder update. Legacy registrations keep their existing SOS channel.
- Migration 013 adds structured prescription snapshots, ordered encrypted item details, decimal external quantities and issuance request uniqueness. Historical clinical values and stored PDFs are retained. Deploy updated server/readers with v2 issuance disabled, release desktop/mobile, complete clinician review, then enable the flag. See [prescribing rollout](../workflows/PRESCRIBING-ROLLOUT.md) and [API contract](../workflows/STRUCTURED-PRESCRIBING.md).
- Migration 014 adds account-scoped SOS request identities and a delivery lease to `EMERGENCY_ALERTS`. Existing alerts have no scheduled delivery. Deploy the API and confirm the SOS Dispatch Worker is running before releasing the keyed mobile client. Test an interrupted receipt and a concurrent retry against disposable MySQL.
- Migration 015 adds encrypted author-owned incident report drafts and history indexes. The pending worklist keeps unfinished reports across days. [Responder records and client rollout](../workflows/RESPONDER-RECORDS.md).
- Migration 017 adds responder applications, reviewers, assessments, private evidence, appointments and notices. Existing roles/flags become draft candidates, never approvals. Preserve staged legacy access while clinic reviewers prepare a roster, deploy clients, then explicitly enable qualification enforcement. The optional [development fixture](../../../README.md#synthetic-clinic-data) includes labelled synthetic scenarios. Production migrations do not fabricate approval. See [qualification deployment](../workflows/RESPONDER-QUALIFICATIONS.md#deployment-and-synthetic-scenarios).
- Migration 018 adds `APPOINTMENTS.last_reminder_lead_minutes`. The worker interprets an old sent flag as a 24-hour checkpoint when the new value is absent. Stop old API processes before upgrading, then deploy the updated server before the desktop editor. Before rolling back to an earlier server, set **Appointment reminders** to a single 1,440-minute entry and apply the policy to remove the override. Then follow the ledger rollback steps above. [Server Policy guide](../../src/config/SERVER-POLICY.md#appointment-reminders)
- Migration 019 added the unique Google account ID and the original demo flag to `USERS`. Migration 020 suspended ambiguous historical seed matches.
- Migration 021 drops the demo flag. It suspends accounts identified as having the published seed password and replaces that credential with a disabled marker. Account records, roles, and Google links carry forward. Before upgrading, verify a desktop administrator can sign in with a unique password. For affected accounts, confirm ownership, reset the password, and reactivate the account as appropriate. For fixture accounts on an isolated local database, use `npm run seed:development` with a new development password. Use a mobile build with `POST /api/auth/mobile/password`. Former demo sessions require a fresh sign-in. [Local fixture setup](../../../README.md#synthetic-clinic-data) · [Mobile sign-in setup](../../../mobile/README.md#psu-google-sign-in)

## Initial administrator

Fresh provisioning creates the schema and role catalog. From `server/`, point `.env` at the new database and run the following commands in PowerShell 7. Use the administrator's actual email and name.

```powershell
$env:BOOTSTRAP_ADMIN_PASSWORD = Read-Host -MaskInput 'Initial administrator password'
try {
    npm run bootstrap:admin -- admin@example.edu First Last
} finally {
    Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD
}
```

The command creates the first account with the Admin role on an empty database. Sign in on desktop and create additional accounts through User Management.

## Rehearsal and recovery

1. Run `node --test` from `server/`. Set `VALETUDO_MIGRATION_TEST_PORT` to the loopback port of an isolated MySQL 8 instance to include the migration rehearsals. The tests create randomly named databases and remove them on teardown. Set `VALETUDO_MIGRATION_TEST_PASSWORD` if that instance requires a root password.
2. Verify a restorable backup and run the migration command against a staging copy of the deployment. Compare grants, responder flags, prescriptions, inventory links, and the policy revision before and after. A second run should report no pending migrations.
3. During the production rollout, stop traffic and older server instances before running the migration command. If a step fails, inspect the pending ledger row and the schema changes already applied. Rehearse the forward fix or restore on a staging copy before resuming production.

The runner uses a MySQL session lock and commits data backfills together with the ledger update. Schema statements run outside that transaction because MySQL DDL can commit implicitly. [MySQL locking functions](https://dev.mysql.com/doc/refman/8.0/en/locking-functions.html) · [Statements that cause implicit commits](https://dev.mysql.com/doc/refman/8.0/en/implicit-commit.html)

- Migration 022 adds durable session revocation and scoped offline sync. [Production rollout and database provisioning](PRODUCTION-SECURITY.md)
- Migration 023 adds the account import receipt table used to recognize completed CSV batches. Migration 024 widens its account count. Migration 025 adds filenames and undo status. [Migration catalog](MIGRATION-CATALOG.md)
