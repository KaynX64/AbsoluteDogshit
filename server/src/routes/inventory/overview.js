// Serves formulary, lot, expiry, reorder, and stock movement views.

import { pool } from '../../db/pool.js';
import { listReorderSuggestions } from '../../inventory/pharmacyAnalytics.js';
import { authenticateToken } from '../../auth/middleware.js';
import { requireRoles } from '../../middleware/rbac.js';

function handleReadError(res, error, logMessage, responseMessage) {
  if (error?.code === 'CLIENT_DISCONNECTED') return;
  console.error(logMessage, error);
  if (!res.destroyed) res.status(500).json({ error: responseMessage });
}

// Mount stock, expiry, reorder, ledger, and catalog reads.
export function registerInventoryOverview(router) {
  // =============================================================================
  // 1. READ / QUERY CATALOGUE & LOGS
  // =============================================================================

  // GET /api/inventory/batches - Fetch batches with active stock
  // List the stock batches visible in the inventory view.
  router.get('/batches', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'DENTIST', 'ADMIN'), async (req, res) => {
    try {
      const [rows] = await pool.query(
        `SELECT b.batch_id, m.medicine_id, m.name, m.generic_name, m.form, m.strength, m.unit, m.reorder_level,
                b.batch_no, b.quantity_on_hand, b.manufacture_date, b.expiry_date, b.supplier,
                DATEDIFF(b.expiry_date, CURDATE()) as days_until_expiry
         FROM MEDICINE_BATCHES b 
         JOIN MEDICINES m ON b.medicine_id = m.medicine_id 
         WHERE b.deleted_at IS NULL 
           AND b.quantity_on_hand > 0
         ORDER BY b.expiry_date ASC`
      );
      res.json(rows);
    } catch (error) {
      handleReadError(res, error, 'Error fetching inventory batches:', 'Failed to fetch inventory batches.');
    }
  });

  // GET /api/inventory/medicines - Master drug catalogue with unexpired available stock
  // List active formulary medicines.
  router.get('/medicines', authenticateToken, requireRoles('DOCTOR', 'DENTIST', 'NURSE', 'ADMIN'), async (req, res) => {
    try {
      const [medicines] = await pool.query(
        `SELECT m.medicine_id, m.name, m.generic_name, m.form, m.strength, m.unit, m.reorder_level,
                COALESCE(SUM(CASE WHEN b.expiry_date > CURDATE() AND b.deleted_at IS NULL AND b.quantity_on_hand > 0 THEN b.quantity_on_hand ELSE 0 END), 0) AS available_stock
         FROM MEDICINES m 
         LEFT JOIN MEDICINE_BATCHES b ON m.medicine_id = b.medicine_id
         WHERE m.is_active = TRUE AND m.deleted_at IS NULL 
         GROUP BY m.medicine_id, m.name, m.generic_name, m.form, m.strength, m.unit, m.reorder_level
         ORDER BY m.name ASC`
      );
      res.json(medicines);
    } catch (error) {
      handleReadError(res, error, 'Failed to fetch medicine master:', 'Failed to fetch medicines catalogue.');
    }
  });

  router.get('/ingredients', authenticateToken, requireRoles('DOCTOR', 'NURSE', 'ADMIN'), async (_req, res) => {
    try {
      const [ingredients] = await pool.query('SELECT name FROM FORMULARY_INGREDIENTS ORDER BY name');
      res.json(ingredients.map(ingredient => ingredient.name));
    } catch (error) {
      handleReadError(res, error, 'Failed to fetch formulary ingredients:', 'Failed to load ingredient choices.');
    }
  });

  // GET /api/inventory/expiring-soon
  // Return batches approaching expiry.
  router.get('/expiring-soon', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'ADMIN'), async (req, res) => {
    try {
      const [rows] = await pool.query(
        `SELECT b.batch_id, m.name, m.generic_name, b.batch_no, b.quantity_on_hand, m.reorder_level,
                DATE_FORMAT(b.expiry_date, '%Y-%m-%d') as expiry_date,
                DATEDIFF(b.expiry_date, CURDATE()) as days_until_expiry,
                CASE 
                  WHEN DATEDIFF(b.expiry_date, CURDATE()) < 0 THEN 'EXPIRED'
                  WHEN DATEDIFF(b.expiry_date, CURDATE()) <= 30 THEN 'CRITICAL (<30d)'
                  ELSE 'EXPIRING SOON'
                END AS alert_level
         FROM MEDICINE_BATCHES b
         JOIN MEDICINES m ON b.medicine_id = m.medicine_id
         WHERE b.deleted_at IS NULL 
           AND b.quantity_on_hand > 0
           AND DATEDIFF(b.expiry_date, CURDATE()) <= 30
         ORDER BY b.expiry_date ASC`
      );
      res.json(rows);
    } catch (error) {
      handleReadError(res, error, 'Error in expiry sweep:', 'Failed to execute expiry sweep.');
    }
  });

  // GET /api/inventory/reorder-suggestions
  // Return medicines at or below their reorder threshold.
  router.get('/reorder-suggestions', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'ADMIN'), async (req, res) => {
    try {
      res.json(await listReorderSuggestions());
    } catch (error) {
      handleReadError(res, error, 'Error computing reorder suggestions:', 'Failed to calculate reorder suggestions.');
    }
  });

  // GET /api/inventory/logs
  // Return recent stock movement entries for the inventory log.
  router.get('/logs', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'ADMIN'), async (req, res) => {
    try {
      const [logs] = await pool.query(
        `SELECT l.log_id, l.batch_id, l.prescription_item_id, pi.prescription_id,
                l.quantity_change, l.transaction_type, l.reason, l.created_at,
                b.batch_no, b.expiry_date,
                m.name AS medicine_name, m.generic_name, m.strength, m.form,
                CONCAT(u.first_name, ' ', u.last_name) AS performed_by_name,
                u.email AS performed_by_email
         FROM INVENTORY_LOGS l
         JOIN MEDICINE_BATCHES b ON l.batch_id = b.batch_id
         JOIN MEDICINES m ON b.medicine_id = m.medicine_id
         JOIN USERS u ON l.performed_by = u.user_id
         LEFT JOIN PRESCRIPTION_ITEMS pi ON pi.item_id = l.prescription_item_id
         ORDER BY l.log_id DESC
         LIMIT 100`
      );
      res.json(logs);
    } catch (error) {
      handleReadError(res, error, 'Error fetching inventory consumption logs:', 'Failed to retrieve inventory logs.');
    }
  });

  // GET /api/inventory/dashboard-summary - Live pharmacy inventory metrics for nurse console
  // Return inventory counts and stock alerts for the dashboard.
  router.get('/dashboard-summary', authenticateToken, requireRoles('NURSE', 'DOCTOR', 'ADMIN'), async (req, res) => {
    try {
      const [lowStock] = await pool.query(
        `SELECT COUNT(*) as count 
         FROM MEDICINE_BATCHES b
         JOIN MEDICINES m ON b.medicine_id = m.medicine_id
         WHERE b.deleted_at IS NULL 
           AND b.quantity_on_hand > 0 
           AND b.quantity_on_hand <= COALESCE(m.reorder_level, 20)
           AND b.expiry_date > CURDATE()`
      );

      const [expiringSoon] = await pool.query(
        `SELECT COUNT(*) as count
         FROM MEDICINE_BATCHES b
         WHERE b.deleted_at IS NULL 
           AND b.quantity_on_hand > 0 
           AND b.expiry_date > CURDATE()
           AND DATEDIFF(b.expiry_date, CURDATE()) <= 30`
      );

      const [expired] = await pool.query(
        `SELECT COUNT(*) as count
         FROM MEDICINE_BATCHES b
         WHERE b.deleted_at IS NULL 
           AND b.quantity_on_hand > 0 
           AND b.expiry_date <= CURDATE()`
      );

      res.json({
        lowStockCount: Number(lowStock[0]?.count) || 0,
        expiringSoonCount: Number(expiringSoon[0]?.count) || 0,
        expiredCount: Number(expired[0]?.count) || 0,
      });
    } catch (error) {
      handleReadError(res, error, 'Error fetching inventory summary:', 'Failed to retrieve inventory summary.');
    }
  });
}
