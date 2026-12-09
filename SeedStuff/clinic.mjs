import { createHash, createHmac, randomUUID } from 'node:crypto';
import { reserveQueueTicket } from '../server/src/appointments/queueTickets.js';
import { VITAL_RULES, formatTriageNote } from '../server/src/appointments/vitals.js';
import { verificationUrl } from '../server/src/documents/publicLinks.js';
import { JWT_SECRET } from '../server/src/utils/secrets.js';
import { addedStudentCases } from './student-cases.mjs';

export const fullName = person => `${person.first_name} ${person.last_name}`;
export const choose = (values, index) => values[index % values.length];
export const dateOffset = (today, days) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
export const reference = person => `MS-${String(person.number).padStart(3, '0')}`;

export async function insertRows(db, table, columns, rows) {
  if (rows.length) await db.query('INSERT INTO ?? (??) VALUES ?', [table, columns, rows]);
}

const courses = ['BS Information Technology', 'BS Nursing', 'BS Business Administration', 'BS Civil Engineering',
  'Bachelor of Elementary Education', 'BS Hospitality Management', 'BS Biology', 'BS Mathematics'];
const departments = ['College of Computing Studies', 'College of Education', 'College of Arts and Sciences', 'College of Business'];
const jobs = [['Campus Library', 'Library Assistant'], ['Facilities', 'Maintenance Technician'],
  ['Registrar', 'Records Assistant'], ['Student Services', 'Administrative Aide'], ['Campus Safety', 'Safety Officer']];

export async function seedProfiles({ db, people, ids, today }) {
  const roles = [], students = [], faculty = [], employees = [], staff = [], consent = [];
  const specialty = { NURSE: 'Campus health nursing', DOCTOR: 'Primary care', DENTIST: 'General dentistry',
    EMERGENCY_RESPONDER: 'Campus emergency response', ADMIN: 'Clinic operations' };
  for (const person of people) {
    const { user_id: id, number: n, role } = person;
    roles.push([id, ids[role]]);
    if (role === 'STUDENT') {
      const student = addedStudentCases.get(n);
      students.push([id, student?.studentNo ?? reference(person), student?.course ?? choose(courses, n * 5), student?.yearLevel ?? 1 + n % 4]);
    }
    else if (role === 'FACULTY') faculty.push([id, reference(person), choose(departments, n), choose(['Instructor', 'Assistant Professor', 'Associate Professor'], n)]);
    else if (role === 'NON_TEACHING') employees.push([id, reference(person), ...choose(jobs, n)]);
    else staff.push([id, role === 'ADMIN' ? reference(person) : null,
      ['NURSE', 'DOCTOR', 'DENTIST'].includes(role) ? `SIM-LIC-${n}` : null, specialty[role], 'University Infirmary']);

    const granted = n % 29 !== 0;
    consent.push([id, granted, dateOffset(today, -120 - n % 70), granted ? null : dateOffset(today, -8 - n % 10)]);
  }
  await insertRows(db, 'USER_ROLES', ['user_id', 'role_id'], roles);
  await insertRows(db, 'STUDENT_PROFILES', ['user_id', 'student_no', 'course', 'year_level'], students);
  await insertRows(db, 'FACULTY_PROFILES', ['user_id', 'faculty_no', 'department', 'position'], faculty);
  await insertRows(db, 'NON_TEACHING_PROFILES', ['user_id', 'employee_no', 'department', 'position'], employees);
  await insertRows(db, 'STAFF_PROFILES', ['user_id', 'admin_no', 'license_no', 'specialty', 'department'], staff);
  await insertRows(db, 'CONSENT_RECORDS', ['user_id', 'is_granted', 'consented_at', 'revoked_at'], consent);
}

const medicalCases = [
  ['Headache after a long laboratory session', 'Tension-type headache', 'Review screen breaks and hydration. Follow up if symptoms persist.'],
  ['Nasal congestion and sneezing for two days', 'Seasonal allergic rhinitis', 'Review symptom triggers and arrange follow-up if symptoms worsen.'],
  ['Loose stools after a campus event', 'Acute uncomplicated gastroenteritis', 'Discuss hydration and return precautions.'],
  ['Ankle soreness after intramural practice', 'Mild ankle sprain', 'Review activity modification and reassess before returning to sports.'],
  ['Dry cough and scratchy throat', 'Upper respiratory tract symptoms', 'Discuss rest and warning signs. Schedule reassessment if symptoms persist.'],
  ['Request for practicum fitness review', 'Routine fitness assessment', 'Review wellness history and document any activity restrictions.'],
  ['Lightheadedness after standing in the enrollment line', 'Transient lightheadedness', 'Observe, review hydration and meal history, and advise follow-up.'],
];
const dentalCases = [
  ['Cold sensitivity on the upper right', 'Localized dentin sensitivity', 'Record the symptomatic tooth and plan a follow-up examination.'],
  ['Routine dental examination', 'Plaque accumulation', 'Review home oral care and schedule routine cleaning.'],
  ['Sensitivity when chewing on the left', 'Suspected early dental caries', 'Record the finding and schedule definitive evaluation.'],
];

async function recordEncounter(db, encrypt, { patient, clinician, appointment, dateTime, complaint, diagnosis, plan }) {
  const [{ insertId }] = await db.execute(`INSERT INTO EMR_RECORDS
    (patient_user_id, doctor_user_id, appointment_id, encounter_date, chief_complaint, diagnosis,
     treatment_plan, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [patient.user_id, clinician.user_id, appointment, dateTime, encrypt(complaint), encrypt(diagnosis),
    encrypt(plan), encrypt('Synthetic clinical narrative for development.'), dateTime, dateTime]);
  return insertId;
}

function recordedVitals(emr, vitals, nurse, dateTime) {
  return Object.entries(vitals).map(([metric, value]) => [emr, metric, value, VITAL_RULES[metric].unit, nurse.user_id, dateTime]);
}

export async function seedAddedStudentVisits({ db, students, byRole, today, encrypt }) {
  const rows = [];
  for (const [index, patient] of students.entries()) {
    const visit = addedStudentCases.get(patient.number).visit;
    const dateTime = `${dateOffset(today, visit.days)} ${visit.time}`;
    const clinician = choose(byRole.DOCTOR, index);
    const nurse = choose(byRole.NURSE, index);
    const [{ insertId: appointment }] = await db.execute(`INSERT INTO APPOINTMENTS
      (patient_user_id, doctor_user_id, date_time, appointment_type, status, reminder_sent, booked_at, notes)
      VALUES (?, ?, ?, ?, 'completed', TRUE, ?, 'Synthetic clinic fixture')`,
    [patient.user_id, clinician.user_id, dateTime, visit.type, `${dateOffset(today, visit.days - 2)} 10:00:00`]);
    const emr = await recordEncounter(db, encrypt, { ...visit, patient, clinician, appointment, dateTime });
    rows.push(...recordedVitals(emr, visit.vitals, nurse, dateTime));
  }
  await insertRows(db, 'VITAL_SIGNS', ['emr_id', 'metric', 'value', 'unit', 'recorded_by', 'recorded_at'], rows);
}

export async function seedVisits({ db, patients, byRole, today, encrypt, attach }) {
  const completed = [], vitalsRows = [], dentalRows = [];
  // Three terms of history, upcoming bookings, and current medical/dental queues.
  for (let i = 0; i < 520; i++) {
    const patient = choose(patients, i * 53);
    const dental = i % 5 === 1 || i === 518;
    const clinician = choose(byRole[dental ? 'DENTIST' : 'DOCTOR'], i);
    const nurse = choose(byRole.NURSE, i);
    const status = i < 400 ? 'completed' : i < 470 ? 'scheduled' : i < 490 ? 'cancelled' : i < 508 ? 'no_show' : i < 517 ? 'checked_in' : 'serving';
    const live = i >= 508;
    const day = live ? today : dateOffset(today, status === 'scheduled' ? 2 + i % 19 : -(1 + i * 37 % 210));
    const dateTime = `${day} ${String(8 + i % 8).padStart(2, '0')}:${i % 2 ? '15' : '45'}:00`;
    const [complaint, diagnosis, plan] = choose(dental ? dentalCases : medicalCases, i);
    const vitals = { systolic_bp: 108 + i * 3 % 25, diastolic_bp: 66 + i * 5 % 18,
      pulse: 62 + i * 7 % 27, temperature: (36.3 + i % 11 / 10).toFixed(1), spo2: 97 + i % 4 };
    const [{ insertId: appointment }] = await db.execute(`INSERT INTO APPOINTMENTS
      (patient_user_id, doctor_user_id, date_time, appointment_type, status, reminder_sent, booked_at,
       cancelled_reason, notes, last_reminder_lead_minutes)
      VALUES (?, ?, ?, ?, ?, TRUE, ?, ?, ?, ?)`,
    [patient.user_id, clinician.user_id, dateTime, dental ? 'Dental Checkup' : 'General consultation', status,
      `${dateOffset(today, status === 'scheduled' || live ? -2 : -(4 + i * 37 % 210))} 08:30:00`,
      status === 'cancelled' ? 'Class or work schedule changed.' : null,
      live ? `${formatTriageNote(vitals)}${complaint}. Synthetic exercise.` : 'Synthetic clinic fixture',
      status === 'scheduled' ? 0 : null]);

    if (live) {
      const counter = dental ? 2 : 1;
      const { queueDate, queueNumber } = await reserveQueueTicket(db, counter);
      await db.execute(`INSERT INTO QUEUE (patient_user_id, appointment_id, queue_date, counter_id, queue_number,
        status, served_at, estimated_wait) VALUES (?, ?, ?, ?, ?, ?, IF(? = 'serving', NOW(), NULL), ?)`,
      [patient.user_id, appointment, queueDate, counter, queueNumber, status === 'serving' ? 'in-consultation' : 'waiting', status, i % 5 * 5]);
    }
    if (status !== 'completed') continue;

    const emr = await recordEncounter(db, encrypt, { patient, clinician, appointment, dateTime, complaint, diagnosis, plan });
    completed.push({ emr, appointment, patient, clinician, nurse, dental, day, diagnosis, plan, index: i });
    vitalsRows.push(...recordedVitals(emr, vitals, nurse, dateTime));
    if (dental) {
      const chart = { 3: { number: 3, condition: i % 2 ? 'filled' : 'sound' }, 8: { number: 8, condition: 'sound' },
        19: { number: 19, condition: i % 3 === 0 ? 'caries' : 'sound', notes: 'Synthetic chart finding' } };
      dentalRows.push([emr, patient.user_id, clinician.user_id, encrypt(JSON.stringify(chart)), dateTime]);
    }
    if (i % 29 === 0) {
      const file = await attach(`encounter-${emr}.pdf`, { title: 'Encounter supporting note', person: fullName(patient),
        reference: `SIM-EMR-${emr}`, date: day, summary: 'Supplemental note from the fictional campus simulation clinic.',
        sections: [['Presenting concern', complaint], ['Encounter finding', diagnosis], ['Follow-up', plan], ['Recorded by', fullName(clinician)]] });
      await db.execute(`INSERT INTO EMR_ATTACHMENTS (emr_id, file_name, s3_key, file_size, mime_type, uploaded_by, uploaded_at)
        VALUES (?, ?, ?, ?, 'application/pdf', ?, ?)`, [emr, file.name, file.key, file.size, clinician.user_id, dateTime]);
    }
  }
  await insertRows(db, 'VITAL_SIGNS', ['emr_id', 'metric', 'value', 'unit', 'recorded_by', 'recorded_at'], vitalsRows);
  await insertRows(db, 'DENTAL_CHARTS', ['emr_id', 'patient_user_id', 'dentist_user_id', 'chart_data', 'created_at'], dentalRows);
  return completed;
}

const formulary = [
  ['Paracetamol', 'Tablet', '500 mg', 'pcs'], ['Cetirizine', 'Tablet', '10 mg', 'pcs'],
  ['Oral rehydration salts', 'Sachet', 'Low osmolarity', 'pcs'], ['Ibuprofen', 'Tablet', '200 mg', 'pcs'],
  ['Loratadine', 'Tablet', '10 mg', 'pcs'], ['Saline nasal spray', 'Spray', '0.65%', 'bottle'],
  ['Calcium carbonate', 'Tablet', '500 mg', 'pcs'], ['Aluminum/magnesium antacid', 'Suspension', '200 mg/200 mg per 5 mL', 'bottle'],
  ['Dextromethorphan', 'Syrup', '15 mg/5 mL', 'bottle'], ['Ascorbic acid', 'Tablet', '500 mg', 'pcs'],
  ['Aspirin', 'Tablet', '325 mg', 'pcs'], ['Ferrous sulfate', 'Tablet', '325 mg', 'pcs'],
];

export async function seedPharmacy({ db, completed, byRole, today, encrypt, attach }) {
  const stock = [];
  const receiver = byRole.NURSE[0].user_id;
  for (const [index, [name, form, strength, unit]] of formulary.entries()) {
    await db.execute('INSERT IGNORE INTO FORMULARY_INGREDIENTS (name) VALUES (?)', [name]);
    const [{ insertId: id }] = await db.execute(`INSERT INTO MEDICINES (name, generic_name, form, strength, unit, reorder_level)
      VALUES (?, ?, ?, ?, ?, ?)`, [`Training ${name}`, name, form, strength, unit, 12 + index % 4 * 3]);
    const lots = [];
    for (const [lot, days] of [index % 3 === 0 ? -12 : 7 + index * 4, 120 + index * 7, 290 + index * 13].entries()) {
      const quantity = lot === 1 ? (index % 2 ? 160 : 80) : index % 2 ? 22 : 3;
      const [{ insertId: batch }] = await db.execute(`INSERT INTO MEDICINE_BATCHES
        (medicine_id, batch_no, manufacture_date, expiry_date, supplier, quantity_on_hand, received_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`, [id, `MS-${index + 1}-${lot + 1}`, dateOffset(today, -260),
        dateOffset(today, days), choose(['North Bay Training Supply', 'Riverbend Simulation Pharmacy'], index),
        quantity, dateOffset(today, -60 - index)]);
      lots.push(batch);
      await db.execute(`INSERT INTO INVENTORY_LOGS (batch_id, quantity_change, transaction_type, reason, performed_by, created_at)
        VALUES (?, ?, 'receive', 'Synthetic stock delivery', ?, ?)`, [batch, quantity, receiver, dateOffset(today, -60 - index)]);
    }
    stock.push({ id, name, lots });
  }
  for (const [a, b, severity, description] of [
    [1, 4, 'moderate', 'Duplicate oral antihistamine therapy may increase adverse effects.'],
    [3, 10, 'severe', 'Concurrent NSAID and aspirin use can increase gastrointestinal bleeding risk.'],
    [6, 11, 'moderate', 'Calcium can reduce absorption of oral iron when taken together.'],
  ]) {
    await db.execute(`INSERT INTO DRUG_INTERACTIONS
      (medicine_id_a, medicine_id_b, severity, interaction_type, description, recommendation, source)
      VALUES (?, ?, ?, 'Additive or absorption effect', ?, 'Review before issuing the combination.', 'Synthetic training formulary')`,
    [stock[a].id, stock[b].id, severity, description]);
  }

  const encounters = completed.filter(visit => !visit.dental).sort((a, b) => b.day.localeCompare(a.day));
  for (const [i, visit] of encounters.slice(0, 72).entries()) {
    const { clinician, patient, emr, day, index } = visit;
    const medicine = stock[[0, 1, 2, 0, 5, 2, 0][index % 7]];
    const status = i < 8 ? 'active' : i % 6 === 0 ? 'cancelled' : i % 5 === 0 ? 'expired' : 'dispensed';
    const expires = status === 'active' ? dateOffset(today, 6 + i) : status === 'expired' ? dateOffset(today, -1) : dateOffset(day, 7);
    const uuid = randomUUID();
    const token = `RX.${uuid}.${createHmac('sha256', JWT_SECRET).update(uuid).digest('hex').slice(0, 16)}`;
    const file = await attach(`prescription-${emr}.pdf`, { title: 'Simulated prescription', reference: `SIM-RX-${emr}`,
      person: fullName(patient), date: day, summary: 'Medication workflow exercise. This document must not be used to dispense medicine.',
      sections: [['Training formulary item', medicine.name], ['Clinical exercise', visit.diagnosis],
        ['Dispensing scenario', `Status at import: ${status}. Validity date in the exercise: ${expires}.`], ['Training clinician', fullName(clinician)]],
      verificationUrl: verificationUrl(token) });
    const [{ insertId: rx }] = await db.execute(`INSERT INTO PRESCRIPTIONS
      (emr_id, patient_user_id, doctor_user_id, issued_at, expires_at, status, notes, qr_token, signature_metadata, pdf_s3_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [emr, patient.user_id, clinician.user_id, day, expires, status,
      encrypt('Synthetic medication workflow. No clinical instructions.'), token,
      JSON.stringify({ signer_user_id: clinician.user_id, signer_role: 'DOCTOR', synthetic: true }), file.key]);
    const dispensed = status === 'dispensed' ? 2 : 0;
    const [{ insertId: item }] = await db.execute(`INSERT INTO PRESCRIPTION_ITEMS
      (prescription_id, medicine_id, dosage, frequency, route, quantity_prescribed, quantity_dispensed, instructions)
      VALUES (?, ?, 'Training entry', 'Per simulated plan', ?, 2, ?, ?)`,
    [rx, medicine.id, medicine.id === stock[5].id ? 'Intranasal' : 'Oral', dispensed, encrypt('Simulation only.')]);
    if (dispensed) {
      await db.execute('UPDATE MEDICINE_BATCHES SET quantity_on_hand = quantity_on_hand - ? WHERE batch_id = ?', [dispensed, medicine.lots[1]]);
      await db.execute(`INSERT INTO INVENTORY_LOGS
        (batch_id, prescription_item_id, quantity_change, transaction_type, reason, performed_by, created_at)
        VALUES (?, ?, ?, 'dispense', 'Synthetic issue against prescription', ?, ?)`, [medicine.lots[1], item, -dispensed, receiver, day]);
    }
  }

  for (const [i, visit] of encounters.slice(0, 32).entries()) {
    const { clinician, patient, day, appointment } = visit;
    const purpose = choose(['Practicum readiness', 'Sports participation', 'Academic activity', 'Work placement'], i);
    const status = i < 24 ? 'approved' : choose(['pending', 'rejected', 'expired', 'revoked'], i);
    const expires = status === 'expired' ? dateOffset(today, -1) : dateOffset(today, 21 + i);
    const token = `CLR.${randomUUID()}.${Date.now()}`;
    const file = status === 'approved' ? await attach(`clearance-${appointment}.pdf`, { title: 'Simulated medical clearance',
      person: fullName(patient), date: day, reference: `SIM-CLR-${appointment}`,
      summary: 'Example of the clearance process for a fictional campus participant.',
      sections: [['Purpose', purpose], ['Exercise validity', `The simulated record is valid through ${expires}.`],
        ['Recorded by', `${fullName(clinician)} / fictional training clinician`]], verificationUrl: verificationUrl(token) }) : null;
    await db.execute(`INSERT INTO MEDICAL_CLEARANCES
      (user_id, purpose, status, issued_by, issued_at, expires_at, qr_token, signature_metadata, pdf_s3_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [patient.user_id, purpose, status, clinician.user_id, day, expires, token,
      JSON.stringify({ appointment_id: appointment, signer_user_id: clinician.user_id, signer_role: 'DOCTOR', synthetic: true,
        document_sha256: createHash('sha256').update(`${patient.user_id}:${purpose}:${token}`).digest('hex'),
        clinical_remarks: 'Synthetic training record.' }), file?.key ?? null]);
  }
}
