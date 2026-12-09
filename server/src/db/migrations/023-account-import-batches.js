export default {
  version: 23,
  name: 'Database Studio account import receipts',
  async schema(connection) {
    await connection.query(`CREATE TABLE IF NOT EXISTS ACCOUNT_IMPORT_BATCHES (
      actor_id BIGINT NOT NULL,
      batch_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      preview_token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      account_count SMALLINT UNSIGNED NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (actor_id, batch_id)
    ) ENGINE=InnoDB`);
  },
};
