// Adds the demo formulary to a local development database.
import 'dotenv/config';

const label = 'Synthetic clinic fixture';
const formulary = [
  { name: 'Paracetamol', form: 'Tablet', strength: '500 mg', unit: 'pcs', lots: [[8, 60], [180, 40]] },
  { name: 'Cetirizine', form: 'Tablet', strength: '10 mg', unit: 'pcs', lots: [[120, 5]] },
  { name: 'Oral rehydration salts', form: 'Powder', strength: '20.5 g', unit: 'pcs', lots: [[-10, 12]] },
];

async function insertInventory(db, nurseId) {
  const batchNumbers = formulary.flatMap((medicine, index) => medicine.lots.map(
    (_, lotIndex) => `CLINIC-DEMO-${index + 1}-${lotIndex + 1}`,
  ));
  const [existing] = await db.query(
    `SELECT b.batch_no FROM MEDICINE_BATCHES b JOIN INVENTORY_LOGS l ON l.batch_id = b.batch_id
     WHERE l.transaction_type = 'receive' AND l.reason = ? AND b.batch_no IN (?)`, [label, batchNumbers],
  );
  if (new Set(existing.map(batch => batch.batch_no)).size === batchNumbers.length) return false;
  if (existing.length) throw new Error('Some inventory fixture lots already exist. Use a fresh development database for another copy.');

  for (const [index, medicine] of formulary.entries()) {
    const [{ insertId: medicineId }] = await db.execute(
      'INSERT INTO MEDICINES (name, generic_name, form, strength, unit) VALUES (?, ?, ?, ?, ?)',
      [`Demo ${medicine.name}`, medicine.name, medicine.form, medicine.strength, medicine.unit],
    );
    for (const [lotIndex, [expiryDays, quantity]] of medicine.lots.entries()) {
      const [{ insertId: batchId }] = await db.execute(
        `INSERT INTO MEDICINE_BATCHES (medicine_id, batch_no, manufacture_date, expiry_date, supplier, quantity_on_hand)
         VALUES (?, ?, CURDATE() - INTERVAL 180 DAY, DATE_ADD(CURDATE(), INTERVAL ? DAY), ?, ?)`,
        [medicineId, `CLINIC-DEMO-${index + 1}-${lotIndex + 1}`, expiryDays, label, quantity],
      );
      await db.execute(
        `INSERT INTO INVENTORY_LOGS (batch_id, quantity_change, transaction_type, reason, performed_by)
         VALUES (?, ?, 'receive', ?, ?)`, [batchId, quantity, label, nurseId],
      );
    }
  }
  return true;
}

async function seedInventory(db) {
  const [nurses] = await db.query(
    `SELECT u.user_id FROM USERS u
     JOIN USER_ROLES ur ON ur.user_id = u.user_id JOIN ROLES r ON r.role_id = ur.role_id
     WHERE r.code = 'NURSE' AND u.is_active = TRUE AND u.deleted_at IS NULL
       AND (? IS NULL OR u.email = ?)
     ORDER BY u.user_id FOR UPDATE`,
    Array(2).fill(process.env.INVENTORY_FIXTURE_NURSE_EMAIL || null),
  );
  if (nurses.length !== 1) {
    throw new Error('Set INVENTORY_FIXTURE_NURSE_EMAIL to an active nurse account in the local database.');
  }
  return insertInventory(db, nurses[0].user_id);
}

const loopback = ['127.0.0.1', 'localhost', '::1'];
if (!process.argv.includes('--development-fixture') || process.env.NODE_ENV === 'production' ||
    !loopback.includes(process.env.DB_HOST || '127.0.0.1')) {
  console.error('Use --development-fixture with a loopback development database.');
  process.exitCode = 1;
} else {
  let pool;
  try {
    ({ pool } = await import('../src/db/pool.js'));
    const { inTransaction } = await import('../src/db/transaction.js');
    const inserted = await inTransaction(seedInventory, { retries: 2 });
    console.log(inserted ? 'Added 3 demo medicines and 4 inventory lots.' : 'The inventory fixture is already present.');
  } catch (error) {
    console.error('Inventory fixture failed:', error.code || error.message);
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
