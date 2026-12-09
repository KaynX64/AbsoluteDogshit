import { RESPONSE_STAFF_ROLES } from '../../emergency/qualificationPolicy.js';
import { fail } from '../../utils/httpError.js';
import { evaluatePasswordStrength } from '../../utils/passwordPolicy.js';

const licensedRoles = ['DOCTOR', 'DENTIST', 'NURSE'];
const staffRoles = [...licensedRoles, 'EMERGENCY_RESPONDER', 'ADMIN'];

export function checkInitialPassword(password, account) {
  return evaluatePasswordStrength(String(password), {
    email: String(account.email).trim(),
    firstName: String(account.first_name).trim(),
    lastName: String(account.last_name).trim(),
  });
}

export function newAccountProfile(account) {
  const { role_code, year_level } = account;
  const value = field => account[field] ? String(account[field]).trim() : null;
  if (role_code === 'STUDENT') {
    if (year_level != null && year_level !== '' &&
        (!['number', 'string'].includes(typeof year_level) || !Number.isInteger(Number(year_level)) ||
          Number(year_level) < 1 || Number(year_level) > 6)) {
      throw fail('Year level must be a whole number from 1 to 6.');
    }
    const student_no = value('student_no');
    if (!student_no) throw fail('Student number is required for STUDENT accounts.');
    return { table: 'STUDENT_PROFILES', values: {
      student_no, course: value('course') ?? 'General', year_level: Number(year_level) || 1,
    } };
  }
  if (staffRoles.includes(role_code)) {
    const license_no = value('license_no');
    if (licensedRoles.includes(role_code) && !license_no) {
      throw fail('A PRC license number is required for DOCTOR, DENTIST and NURSE accounts.');
    }
    return { table: 'STAFF_PROFILES', values: {
      admin_no: role_code === 'ADMIN' ? value('admin_no') : null,
      license_no, specialty: value('specialty'), department: value('department') ?? 'University Infirmary',
    } };
  }
  if (role_code === 'FACULTY') {
    const faculty_no = value('faculty_no');
    if (!faculty_no) throw fail('Faculty number is required for FACULTY accounts.');
    return { table: 'FACULTY_PROFILES', values: {
      faculty_no, department: value('department') ?? 'Academic Affairs', position: value('position') ?? 'Faculty Member',
    } };
  }
  if (role_code === 'NON_TEACHING') {
    return { table: 'NON_TEACHING_PROFILES', values: {
      employee_no: value('employee_no'), department: value('department') ?? 'General Services',
      position: value('position') ?? 'Support Staff',
    } };
  }
  return null;
}

export async function insertNewAccount(connection, account, roleId, passwordHash, profile) {
  const { email, first_name, last_name, phone, is_active = true, role_code } = account;
  const [result] = await connection.query(
    `INSERT INTO USERS (email, password_hash, first_name, last_name, phone, is_active, requires_responder_appointment)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [email.trim(), passwordHash, first_name.trim(), last_name.trim(), phone ? String(phone).trim() : null,
      is_active ? 1 : 0, RESPONSE_STAFF_ROLES.includes(role_code) ? 1 : 0],
  );
  const userId = result.insertId;
  await connection.query('INSERT INTO USER_ROLES (user_id, role_id) VALUES (?, ?)', [userId, roleId]);
  if (profile) {
    await connection.query('INSERT INTO ?? SET ?', [profile.table, { user_id: userId, ...profile.values }]);
  }
  return userId;
}
