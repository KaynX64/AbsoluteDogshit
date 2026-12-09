// Runs shared queries for department activity, active roles, and inventory reports.

import { pool } from '../db/pool.js';

// Count consultations by patient department with an optional result limit.
export async function listConsultationsByDepartment({ fallback = 'General Walk-in', limit, database = pool, range } = {}) {
  const [rows] = await database.query(
    `SELECT department, COUNT(*) AS count
     FROM (
       SELECT COALESCE(sp.course, fp.department, ?) AS department
       FROM APPOINTMENTS a
       LEFT JOIN STUDENT_PROFILES sp ON a.patient_user_id = sp.user_id
       LEFT JOIN FACULTY_PROFILES fp ON a.patient_user_id = fp.user_id
       WHERE a.status = 'completed' AND a.deleted_at IS NULL
         ${range ? 'AND a.date_time >= ? AND a.date_time < ?' : ''}
     ) AS consultations
     GROUP BY department
     ORDER BY count DESC, department ASC${limit === undefined ? '' : ' LIMIT ?'}`,
    [fallback, ...(range ? [range.start, range.end] : []), ...(limit === undefined ? [] : [limit])],
  );
  return rows;
}

// Count active accounts assigned to each role.
export async function listActiveRoles(database = pool) {
  const [rows] = await database.query(
    `SELECT r.code, r.name, COUNT(u.user_id) AS count
     FROM ROLES r
     LEFT JOIN USER_ROLES ur ON r.role_id = ur.role_id
     LEFT JOIN USERS u ON ur.user_id = u.user_id AND u.is_active = TRUE AND u.deleted_at IS NULL
     GROUP BY r.role_id, r.code, r.name
     ORDER BY count DESC, r.role_id ASC`,
  );
  return rows;
}

// Read medicine lots, quantities, and expiry dates for an inventory report.
export async function listInventoryForReport({ orderByExpiry = false } = {}) {
  const [rows] = await pool.query(
    `SELECT m.name, b.batch_no, b.quantity_on_hand, b.expiry_date,
            DATEDIFF(b.expiry_date, CURDATE()) AS days_until_expiry
     FROM MEDICINE_BATCHES b
     JOIN MEDICINES m ON b.medicine_id = m.medicine_id
     WHERE b.deleted_at IS NULL${orderByExpiry ? ' ORDER BY b.expiry_date ASC' : ''}`,
  );
  return rows;
}

// Read the medicine batches that meet the dashboard's inventory alert criteria.
export async function listInventoryAlerts(limit, database = pool) {
  const [rows] = await database.query(
    `SELECT b.batch_id, m.name, m.generic_name, b.batch_no, b.quantity_on_hand, m.reorder_level,
            DATE_FORMAT(b.expiry_date, '%Y-%m-%d') AS expiry_date,
            DATEDIFF(b.expiry_date, CURDATE()) AS days_until_expiry
     FROM MEDICINE_BATCHES b
     JOIN MEDICINES m ON b.medicine_id = m.medicine_id
     WHERE b.deleted_at IS NULL AND (b.quantity_on_hand < 25 OR b.expiry_date <= CURDATE() + INTERVAL 90 DAY)
     ORDER BY b.quantity_on_hand ASC, b.batch_id ASC
     LIMIT ?`,
    [limit],
  );
  return rows;
}
