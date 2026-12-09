import { ensureColumns, ensureIndex } from './schema.js';

export default {
  version: 25,
  name: 'Database Studio account import history and undo',
  async schema(connection) {
    await ensureColumns(connection, [
      { table: 'ACCOUNT_IMPORT_BATCHES', column: 'file_name', type: 'VARCHAR(255) CHARACTER SET utf8mb4 NULL' },
      { table: 'ACCOUNT_IMPORT_BATCHES', column: 'undone_at', type: 'DATETIME NULL' },
    ]);
    await ensureIndex(connection, 'ACCOUNT_IMPORT_BATCHES', 'idx_account_import_history', ['created_at', 'actor_id', 'batch_id']);
  },
};
