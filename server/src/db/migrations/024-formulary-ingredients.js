export default {
  version: 24,
  name: 'Formulary ingredient choices',
  async schema(connection) {
    await connection.query(`CREATE TABLE IF NOT EXISTS FORMULARY_INGREDIENTS (
      ingredient_id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(150) NOT NULL UNIQUE,
      CHECK (name = TRIM(name) AND CHAR_LENGTH(name) > 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci`);
  },
  async data(connection) {
    await connection.query(`INSERT IGNORE INTO FORMULARY_INGREDIENTS (name)
      SELECT DISTINCT TRIM(generic_name) COLLATE utf8mb4_0900_as_ci
      FROM MEDICINES WHERE deleted_at IS NULL AND CHAR_LENGTH(TRIM(generic_name)) > 0`);
  },
};
