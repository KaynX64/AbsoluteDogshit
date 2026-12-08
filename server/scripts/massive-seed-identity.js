// Stable roster order is shared by the local importer and password reset.
export const massiveSeedImport = 'massive-seed-v3';
const previousMassiveSeedImport = 'massive-seed-v2';
export const legacyMassiveSeedIdentity = `REGEXP_LIKE(email,
  '^(student|faculty|non-teaching|nurse|doctor|dentist|responder|admin)-[0-9]{3}@massive-seed[.]example[.]invalid$', 'c')`;

const ranges = [
  [340, 'student', 'STUDENT', 'LN', 4], [55, 'faculty', 'FACULTY', 'FAC', 4],
  [55, 'non-teaching', 'NON_TEACHING', 'NT', 4], [13, 'nurse', 'NURSE', 'NUR', 2],
  [12, 'doctor', 'DOCTOR', 'DOC', 2], [8, 'dentist', 'DENTIST', 'DEN', 2],
  [12, 'responder', 'EMERGENCY_RESPONDER', 'ER', 2], [5, 'admin', 'ADMIN', 'ADM', 2],
];

export const massiveSeedRoster = [];
for (const [count, legacySlug, role, prefix, width] of ranges) {
  for (let serial = 1; serial <= count; serial++) {
    const number = massiveSeedRoster.length + 1;
    const previousEmail = `${prefix}${String(serial).padStart(width, '0')}_ms@psu.edu.ph`;
    massiveSeedRoster.push({ number, role, previousEmail,
      email: role === 'STUDENT' ? `24${previousEmail}` : previousEmail,
      legacyEmail: `${legacySlug}-${String(number).padStart(3, '0')}@massive-seed.example.invalid`,
    });
  }
}
export const originalMassiveSeedRoster = [...massiveSeedRoster];
for (const studentNumber of ['0940', '0617', '0696']) {
  massiveSeedRoster.push({ number: massiveSeedRoster.length + 1, role: 'STUDENT',
    extraStudent: true, email: `24LN${studentNumber}_ms@psu.edu.ph` });
}

export async function readMassiveSeedRegistration(db) {
  const [[entry]] = await db.execute(`SELECT new_value FROM AUDIT_LOGS
    WHERE action IN ('CREATE', 'UPDATE') AND table_affected = 'USERS'
      AND JSON_UNQUOTE(JSON_EXTRACT(new_value, '$.fixture')) IN (?, ?)
    ORDER BY audit_id DESC LIMIT 1`, [massiveSeedImport, previousMassiveSeedImport]);
  if (!entry) return null;
  const metadata = typeof entry.new_value === 'string' ? JSON.parse(entry.new_value) : entry.new_value;
  const ids = metadata.user_ids;
  const current = metadata.fixture === massiveSeedImport;
  const roster = current ? massiveSeedRoster : originalMassiveSeedRoster;
  if (!Array.isArray(ids) || ids.length !== roster.length || new Set(ids).size !== ids.length ||
      ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new Error('The massive fixture import record is incomplete.');
  }
  return { current, members: ids.map((id, index) => [id, current ? roster[index].email : roster[index].previousEmail]) };
}

export async function readMassiveSeedMembers(db) {
  return (await readMassiveSeedRegistration(db))?.members ?? [];
}
