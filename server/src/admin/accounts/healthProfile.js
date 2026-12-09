// Persists validated health fields and audits changes made through the account editor.

import { encrypt } from '../../utils/cryptoVault.js';
import { logAudit } from '../../utils/auditLogger.js';
import { normalizeHealthProfile } from './healthProfileInput.js';

// Store validated fields in the caller's transaction. Preserve fields the caller omitted.
export async function writeHealthProfile(connection, targetUserId, changes) {
  const [[oldProfile]] = await connection.query(
    'SELECT * FROM HEALTH_PROFILES WHERE user_id = ? AND deleted_at IS NULL FOR UPDATE',
    [targetUserId],
  );
  const resolve = field => Object.hasOwn(changes, field) ? changes[field] : oldProfile?.[field] ?? null;
  const resolveEncrypted = field => Object.hasOwn(changes, field) ? encrypt(changes[field]) : oldProfile?.[field] ?? null;
  const values = {
    blood_type: resolve('blood_type'),
    allergies: resolveEncrypted('allergies'),
    chronic_conditions: resolveEncrypted('chronic_conditions'),
    emergency_contact_name: resolve('emergency_contact_name'),
    emergency_contact_phone: resolve('emergency_contact_phone'),
    sex: resolve('sex'),
    date_of_birth: resolve('date_of_birth'),
    height: resolve('height'),
    weight: resolve('weight'),
  };

  const [result] = await connection.query(
    `INSERT INTO HEALTH_PROFILES
     (user_id, blood_type, allergies, chronic_conditions, emergency_contact_name,
      emergency_contact_phone, sex, date_of_birth, height, weight)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       blood_type = VALUES(blood_type),
       allergies = VALUES(allergies),
       chronic_conditions = VALUES(chronic_conditions),
       emergency_contact_name = VALUES(emergency_contact_name),
       emergency_contact_phone = VALUES(emergency_contact_phone),
       sex = VALUES(sex),
       date_of_birth = VALUES(date_of_birth),
       height = VALUES(height),
       weight = VALUES(weight),
       version = version + 1`,
    [
      targetUserId, values.blood_type, values.allergies, values.chronic_conditions,
      values.emergency_contact_name, values.emergency_contact_phone, values.sex,
      values.date_of_birth, values.height, values.weight,
    ],
  );
  const previousProfileId = oldProfile?.profile_id ?? null;
  return { profileId: previousProfileId ?? result.insertId, previousProfileId, values };
}

// Validate and audit individual account-editor changes.
export async function saveHealthProfile(connection, targetUserId, profile, {
  actorId, ipAddress, operation = 'ADMIN_ADVANCED_PROFILE_OVERRIDE',
}) {
  if (profile === undefined) return;
  const { previousProfileId, values } = await writeHealthProfile(connection, targetUserId, normalizeHealthProfile(profile));
  await logAudit(connection, {
    userId: actorId,
    action: previousProfileId ? 'UPDATE' : 'CREATE',
    table: 'HEALTH_PROFILES',
    recordId: previousProfileId,
    oldValue: null,
    newValue: {
      operation,
      patient_user_id: targetUserId,
      blood_type: values.blood_type,
      sex: values.sex,
      date_of_birth: values.date_of_birth,
      height: values.height,
      weight: values.weight,
      encrypted: true,
    },
    ipAddress,
  });
}
