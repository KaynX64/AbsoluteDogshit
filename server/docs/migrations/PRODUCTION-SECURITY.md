# Production rollout for migration 022

Stop older API instances. In a deployment job, set `DB_USER` and `DB_PASSWORD` to a migration identity with schema privileges on the HealthLink database and run `npm run migrate`. The migration converts existing ADMIN accounts with no grants to explicit SUPER_ADMIN grants once. Review that account list before deployment. New admins require explicit grants. Grant CLINICAL_SYNC only to administrators who perform intake.

Run the API with a separate non-root database user with SELECT, INSERT, UPDATE and DELETE on the application schema. Provide the migration credentials only to the deployment job. Start the updated API, then update desktop clients. Everyone must sign in again. Older workstation caches contain data downloaded under the former policy. Upgrade or retire those installations before returning them to shared use. Keep pending offline edits with their owner during the upgrade.


## Provision the production database identities

Run the following as the database administrator for the intended HealthLink schema. Replace the host patterns with the actual application and deployment hosts. MySQL 8 returns generated passwords once. Store the two results in their respective secret stores.

```sql
CREATE USER 'valetudo_app'@'<api-host>' IDENTIFIED BY RANDOM PASSWORD;
GRANT SELECT, INSERT, UPDATE, DELETE ON valetudo_healthlink.* TO 'valetudo_app'@'<api-host>';
CREATE USER 'valetudo_migrate'@'<deploy-host>' IDENTIFIED BY RANDOM PASSWORD;
GRANT ALL PRIVILEGES ON valetudo_healthlink.* TO 'valetudo_migrate'@'<deploy-host>';
```

Provision an empty database using the base schema. For an existing database, use the migration command. The API reads DB_USER and DB_PASSWORD from its runtime environment. The migration job reads the same variable names from its own environment. On a host using the Compose stack, keep the root Compose environment separate from the API environment. Schedule backups independently of the production API.

The backup service requires the recovery public certificate. Rehearse decryption and restoration with the separately held private key. [Backup setup](../../../README.md#daily-mysql-and-minio-backups) · [Restore procedure](../../../scripts/backup/RESTORE.md)

Compare the SHA-256 fingerprint of each deployed certificate's DER-encoded public key against `e30d4ac400aa4147e8a378852d0fb2968be1a9cc58fdd9805d1bbcd3b637ebf3`. Reissue matching certificates with a new private key, including certificates on TLS-terminating proxies. The API refuses to start with that exposed public-key fingerprint.
