export default {
  version: 24,
  name: 'Widen account import receipt counts',
  async schema(connection) {
    await connection.query('ALTER TABLE ACCOUNT_IMPORT_BATCHES MODIFY COLUMN account_count BIGINT UNSIGNED NOT NULL');
  },
};
