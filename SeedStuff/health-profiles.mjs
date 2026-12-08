import { choose, dateOffset, insertRows } from './clinic.mjs';
import { addedStudentCases } from './student-cases.mjs';

const mobilePrefixes = ['0917', '0918', '0920', '0927', '0939', '0945', '0961', '0977', '0998', '0999'];
const emergencyContacts = [
  ['Mother', ['Maribel', 'Josefina', 'Cecilia', 'Corazon']], ['Father', ['Ernesto', 'Antonio', 'Roberto', 'Oscar']],
  ['Aunt', ['Lourdes', 'Felisa', 'Rosalinda']], ['Uncle', ['Renato', 'Eduardo', 'Orlando']],
  ['Sibling', ['Elise', 'Andres', 'Rina', 'Emil']],
];

function mobileNumber(serial) {
  const suffix = String((2_610_538 + serial * 7_919) % 10_000_000).padStart(7, '0');
  return choose(mobilePrefixes, serial) + suffix;
}

// Retain the first 500 accounts' numbers and their separate contact numbers.
const phoneSerial = person => person.number + (person.extraStudent ? 500 : 0);

function immunizations(n) {
  const history = [];
  if (n % 10 !== 0) history.push('COVID-19 Primary Series');
  if (n % 10 !== 0 && n % 3 === 0) history.push('COVID-19 Booster');
  if (n % 4 < 2) history.push('Influenza (Flu) 2026');
  if (n % 6 !== 0) history.push('Hepatitis B');
  if (n % 5 < 3) history.push('Tetanus Toxoid');
  if (n % 7 !== 0) history.push('Measles-Mumps-Rubella (MMR)');
  if (n % 3 === 1) history.push('Varicella (Chickenpox)');
  if (n % 8 === 5) history.push('HPV');
  return JSON.stringify(history.length ? history : ['Hepatitis B']);
}

function healthData(person, today, encrypt) {
  const n = person.number;
  const student = addedStudentCases.get(n)?.profile;
  if (student) {
    const { allergy, condition, contact, vaccines, ...demographics } = student;
    return { ...demographics, allergies: encrypt(allergy), chronic_conditions: encrypt(condition),
      emergency_contact_name: contact, emergency_contact_phone: mobileNumber(phoneSerial(person) + 500),
      immunization_history: JSON.stringify(vaccines) };
  }
  const age = person.role === 'STUDENT' ? 18 + n % 8 : 24 + n % 34;
  const allergy = n % 5 === 0 ? choose(['House dust mites', 'Shellfish', 'Pollen', 'Adhesive tape', 'Penicillin'], Math.floor(n / 5))
    : 'None reported';
  const condition = n % 11 === 0 ? choose(['Asthma', 'Seasonal allergic rhinitis', 'Migraine', 'Atopic dermatitis'], Math.floor(n / 11))
    : age >= 35 && n % 13 === 0 ? 'Hypertension' : 'None reported';
  const [relationship, names] = choose(emergencyContacts, n);
  return {
    blood_type: choose(['O+', 'A+', 'O+', 'B+', 'A+', 'AB+', 'O-', 'B+', 'A-', 'B-'], n * 7),
    allergies: encrypt(allergy),
    chronic_conditions: encrypt(condition),
    immunization_history: immunizations(n),
    emergency_contact_name: `${choose(names, Math.floor(n / emergencyContacts.length))} ${person.last_name} (${relationship})`,
    emergency_contact_phone: mobileNumber(phoneSerial(person) + 500),
    sex: n % 2 ? 'FEMALE' : 'MALE',
    date_of_birth: dateOffset(today, -Math.floor(age * 365.25) - n % 310),
    height: 148 + n * 7 % 41,
    weight: 45 + n * 11 % 44,
  };
}

const healthColumns = ['blood_type', 'allergies', 'chronic_conditions', 'immunization_history', 'emergency_contact_name',
  'emergency_contact_phone', 'sex', 'date_of_birth', 'height', 'weight'];
const emptyTextColumns = new Set(['blood_type', 'allergies', 'chronic_conditions', 'emergency_contact_name', 'emergency_contact_phone']);

export async function seedPatientHealth({ db, people, today, encrypt, upgrade }) {
  const activeRoster = people.filter(person => person.deleted_at === null);
  await db.execute(`UPDATE USERS AS u JOIN JSON_TABLE(?, '$[*]' COLUMNS (
      id BIGINT PATH '$[0]', phone VARCHAR(20) PATH '$[1]'
    )) AS numbers ON u.user_id = numbers.id
    SET u.phone = numbers.phone, u.version = u.version + 1
    WHERE NULLIF(TRIM(u.phone), '') IS NULL AND u.deleted_at IS NULL`,
  [JSON.stringify(activeRoster.map(person => [person.user_id, mobileNumber(phoneSerial(person))]))]);

  const values = activeRoster.map(person => {
    const data = healthData(person, today, encrypt);
    return [person.user_id, ...healthColumns.map(column => data[column])];
  });
  if (!values.length) return;
  if (!upgrade) {
    await insertRows(db, 'HEALTH_PROFILES', ['user_id', ...healthColumns], values);
    return;
  }

  const fillMissing = healthColumns.map(column => {
    const current = `HEALTH_PROFILES.${column}`;
    const saved = emptyTextColumns.has(column) ? `NULLIF(${current}, '')` : current;
    return `${column} = IF(HEALTH_PROFILES.deleted_at IS NULL, COALESCE(${saved}, incoming.${column}), ${current})`;
  });
  await db.query(`INSERT INTO HEALTH_PROFILES (user_id, ??) VALUES ? AS incoming ON DUPLICATE KEY UPDATE
    version = version + IF(HEALTH_PROFILES.deleted_at IS NULL, 1, 0), ${fillMissing.join(', ')}`, [healthColumns, values]);
}
