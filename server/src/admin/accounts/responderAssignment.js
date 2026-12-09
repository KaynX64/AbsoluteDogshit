import { RESPONSE_STAFF_ROLES } from '../../emergency/qualificationPolicy.js';
import { assignStaffResponder, recordAppointmentEnd } from '../../emergency/qualificationService.js';
import { fail } from '../../utils/httpError.js';

// The caller holds the roster lock and the account row lock for the entire edit.
export async function updateStaffResponderAssignment(db, { userId, actorId, role, active, access, requested }) {
  const staff = RESPONSE_STAFF_ROLES.includes(role);
  const automatic = role === 'EMERGENCY_RESPONDER';
  const roleChanged = role !== access.previousRole;
  if (requested !== undefined && typeof requested !== 'boolean') {
    throw fail('is_qualified_responder must be true or false.');
  }
  if (requested !== undefined && !staff) {
    throw fail('Only response staff can change responder access in the account editor.');
  }
  if ((requested !== undefined || (automatic && roleChanged)) && !access.canManageResponders) {
    throw fail('Changing responder access requires the RESPONDERS_MANAGE permission.', 403);
  }

  // A newly assigned staff role must not acquire access from the staged legacy role list.
  if (staff && !RESPONSE_STAFF_ROLES.includes(access.previousRole)) {
    await db.query('UPDATE USERS SET requires_responder_appointment=1 WHERE user_id=?', [userId]);
  }
  if (requested === undefined && !(automatic && access.canManageResponders)) return;

  const [[appointment]] = await db.query(`SELECT appointment_id, application_id, user_id, level, status, end_reason,
      (status='active' AND starts_at<=UTC_TIMESTAMP(3) AND expires_at>UTC_TIMESTAMP(3)) AS is_current
    FROM RESPONDER_APPOINTMENTS WHERE user_id=? ORDER BY appointment_id DESC LIMIT 1 FOR UPDATE`, [userId]);

  if (!automatic && requested === false) {
    if (appointment?.level === 'staff' && ['active', 'suspended'].includes(appointment.status)) {
      await recordAppointmentEnd(db, appointment, actorId, 'revoked', 'Qualified Responder was turned off in Edit Account.');
    }
    await db.query(`UPDATE USERS SET requires_responder_appointment=1,
      is_qualified_responder=IF(?, is_qualified_responder, 0),
      qualified_responder_note=IF(?, qualified_responder_note, NULL) WHERE user_id=?`,
    [appointment?.level === 'community', appointment?.level === 'community', userId]);
    return;
  }

  if (appointment?.level === 'staff' && (appointment.is_current || (!active && appointment.status === 'suspended'))) return;
  const firstActivation = active && appointment?.status === 'suspended' &&
    ['Account created inactive.', 'Account inactive at assignment.'].includes(appointment.end_reason);
  // Saving an existing Emergency Responder's profile must not silently restart an ended appointment.
  if (automatic && !roleChanged && appointment?.level === 'staff' && !firstActivation) return;

  if (appointment?.status === 'active') {
    await recordAppointmentEnd(db, appointment, actorId, 'revoked', 'Replaced by a staff responder assignment in Edit Account.');
  }
  await db.query('UPDATE USERS SET requires_responder_appointment=1 WHERE user_id=?', [userId]);
  await assignStaffResponder(db, { userId, actorId, role, active });
}
