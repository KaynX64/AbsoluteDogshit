import { randomUUID } from 'node:crypto';
import { COMPETENCIES } from '../server/src/emergency/qualificationPolicy.js';
import { choose, dateOffset, fullName, insertRows, reference } from './clinic.mjs';

const scenarios = [
  ['Covered court', 'Participant reported dizziness during an intramural event.', 'Moved to the shaded observation area and handed off to clinic staff.'],
  ['Science laboratory entrance', 'Student reported wrist soreness after slipping on a wet step.', 'Secured the area and arranged an infirmary assessment.'],
  ['Library main entrance', 'Staff member reported feeling faint while standing in line.', 'Escorted to seating and remained with the participant until the clinic team arrived.'],
  ['Student services lobby', 'Participant requested assistance after twisting an ankle.', 'Updated reception and coordinated transport to the infirmary.'],
  ['East campus walkway', 'Student reported breathing discomfort after walking across campus.', 'Relayed the observed symptoms during the clinic handoff.'],
];

export async function seedResponse({ db, patients, byRole, today, encrypt, attach }) {
  const admin = byRole.ADMIN[0];
  const reviewers = [byRole.DOCTOR[0], byRole.NURSE[0], byRole.DENTIST[0]];
  await insertRows(db, 'RESPONDER_REVIEWERS', ['user_id', 'designated_by'], reviewers.map(person => [person.user_id, admin.user_id]));

  const applicants = [...byRole.EMERGENCY_RESPONDER, ...byRole.NURSE.slice(1, 5), ...patients.slice(31, 47)];
  const statuses = ['approved', 'approved', 'approved', 'submitted', 'under_review', 'needs_information', 'training_required', 'rejected', 'withdrawn', 'draft'];
  for (const [i, person] of applicants.entries()) {
    const status = statuses[i % statuses.length];
    const level = i < 16 ? 'staff' : 'community';
    const reviewer = choose(reviewers, i);
    const day = dateOffset(today, i === 11 ? -370 : -4 - i * 2);
    const form = { affiliation: level === 'staff' ? 'Fictional campus clinic team' : 'Fictional campus volunteer group',
      trainingHistory: 'Campus simulation orientation, dispatch communication and a supervised response drill.' };
    const assessment = status === 'approved' ? {
      identityVerified: true, affiliationVerified: true, orientationCompleted: true,
      professionalCredentialsVerified: person.role === 'NURSE', assessor: fullName(reviewer), assessmentDate: day,
      method: 'Simulated campus response station and handoff exercise', notes: 'Fictional assessor record for the development fixture.',
      result: 'passed', competencies: Object.fromEntries(COMPETENCIES.map(key => [key, true])), requiredCredentialExpiry: null,
    } : null;
    const decision = { approved: 'Completed the synthetic competency review.', needs_information: 'Clarify the date of the practice drill.',
      training_required: 'Repeat the privacy and escalation practice stations.', rejected: 'The required simulation orientation was incomplete.' }[status] ?? null;
    const reviewed = ['approved', 'rejected', 'needs_information', 'training_required'].includes(status);
    const [{ insertId: application }] = await db.execute(`INSERT INTO RESPONDER_APPLICATIONS
      (user_id, source, status, requested_level, responsibilities_accepted_at, form, assessment, decision_reason,
       reviewed_by, fixture_key, created_at, updated_at) VALUES (?, 'self', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [person.user_id, status, level, status === 'draft' ? null : day, JSON.stringify(form), assessment ? JSON.stringify(assessment) : null,
      decision, reviewed ? reviewer.user_id : null, `massive-seed-v1:application:${person.number}`, day, day]);

    await db.execute(`INSERT INTO RESPONDER_QUALIFICATION_EVENTS (application_id, actor_id, action, details, created_at)
      VALUES (?, ?, ?, ?, ?)`, [application, reviewed ? reviewer.user_id : person.user_id,
      `SYNTHETIC_${status.toUpperCase()}`, JSON.stringify({ status, level }), day]);
    if (!['draft', 'withdrawn'].includes(status)) {
      const file = await attach(`responder-training-${person.number}.pdf`, { title: 'Responder training evidence',
        person: fullName(person), reference: `SIM-RESP-${person.number}`, date: day,
        summary: 'Attendance and competency worksheet for a fictional campus response drill.',
        sections: [['Applicant affiliation', form.affiliation], ['Course and format', 'Campus orientation, simulated incident intake, and supervised handoff.'],
          ['Practice stations', 'Scene safety, escalation, first aid, basic life support, privacy, and app-assisted dispatch.'],
          ['Training outcome', assessment ? 'Completed the practice stations.' : 'Attendance recorded. Clinic review is pending or incomplete.'],
          ['Simulation coordinator', `${fullName(reviewer)} / fictional coordinator`]] }, { encryptedEvidence: true });
      await db.execute(`INSERT INTO RESPONDER_EVIDENCE (application_id, uploaded_by, file_name, mime_type, file_size, s3_key, created_at)
        VALUES (?, ?, ?, 'application/pdf', ?, ?, ?)`, [application, person.user_id, file.name, file.size, file.key, day]);
    }
    if (status !== 'approved') continue;

    const appointmentStatus = i === 11 ? 'expired' : i === 21 ? 'suspended' : 'active';
    const [{ insertId: appointment }] = await db.execute(`INSERT INTO RESPONDER_APPOINTMENTS
      (user_id, application_id, level, status, approved_by, starts_at, expires_at, ended_at, end_reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [person.user_id, application, level, appointmentStatus, reviewer.user_id,
      day,
      appointmentStatus === 'expired' ? dateOffset(today, -5) : dateOffset(today, 290 - i * 5),
      appointmentStatus === 'active' ? null : dateOffset(today, -5),
      appointmentStatus === 'active' ? null : 'Synthetic appointment lifecycle example.']);
    await db.execute(`INSERT INTO RESPONDER_QUALIFICATION_NOTICES (user_id, appointment_id, notice_key, message, created_at)
      VALUES (?, ?, ?, ?, ?)`, [person.user_id, appointment, `massive-seed-v1:notice:${person.number}`,
      `Your simulated ${level} appointment is ${appointmentStatus}.`, day]);
  }

  for (let i = 0; i < 24; i++) {
    const patient = choose(patients, 9 + i * 11);
    const responder = choose(byRole.EMERGENCY_RESPONDER, [0, 1, 2, 10][i % 4]);
    const status = i < 18 ? 'resolved' : choose(['false_alarm', 'triggered', 'acknowledged', 'dispatched', 'resolved', 'false_alarm'], i - 18);
    const day = status === 'resolved' || status === 'false_alarm' ? dateOffset(today, -1 - i * 3) : today;
    const [place, description, handoff] = choose(scenarios, i);
    const seen = status === 'triggered' ? null : `${day} 09:02:30`;
    const resolved = ['resolved', 'false_alarm'].includes(status) ? `${day} 09:18:00` : null;
    const [{ insertId: alert }] = await db.execute(`INSERT INTO EMERGENCY_ALERTS
      (user_id, location, created_at, status, assigned_responder_id, acknowledged_at, resolved_at, response_time_seconds,
       location_label, notes) VALUES (?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?, ?, ?, ?, ?, ?, ?, ?)`,
    [patient.user_id, `POINT(${120.2 + i * 0.00011} ${16.0 + i * 0.00015})`, `${day} 09:00:00`, status, seen ? responder.user_id : null,
      seen, resolved, seen ? 150 : null, `${place} (simulation)`, description]);
    if (status !== 'resolved') continue;
    if (i < 14) {
      const file = await attach(`incident-${alert}.pdf`, { title: 'Simulated incident report', person: fullName(patient),
        reference: `SIM-INC-${alert}`, date: day, summary: 'After-action record for a fictional campus incident.',
        sections: [['Reported incident', description], ['Location', place], ['Response and handoff', handoff],
          ['Timeline', 'Reported 09:00, acknowledged 09:02, and closed 09:18 in the simulation.'], ['Documented by', fullName(responder)]] });
      await db.execute(`INSERT INTO INCIDENT_REPORTS (alert_id, patient_user_id, resolved_at, incident_details,
        treatment_notes, documented_by, created_at, pdf_s3_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [alert, patient.user_id, resolved, encrypt(description), encrypt(handoff), responder.user_id, resolved, file.key]);
    } else if (i < 17) {
      await db.execute(`INSERT INTO INCIDENT_REPORT_DRAFTS (alert_id, author_id, payload, deferred_at)
        VALUES (?, ?, ?, ?)`, [alert, responder.user_id,
        encrypt(JSON.stringify({ incidentDetails: description, treatmentNotes: handoff, resolvedAt: `${day}T09:18:00.000Z` })),
        i === 16 ? resolved : null]);
    }
  }
}

export async function seedActivity({ db, completed, byRole, today }) {
  await insertRows(db, 'PHI_ACCESS_LOGS', ['user_id', 'patient_user_id', 'table_affected', 'record_id', 'purpose', 'accessed_at'],
    completed.slice(0, 30).map(({ clinician, patient, emr, day }) =>
      [clinician.user_id, patient.user_id, 'EMR_RECORDS', emr, 'Synthetic follow-up chart review', `${day} 16:30:00`]));
  await insertRows(db, 'LOCAL_SYNC_LOGS', ['client_mutation_id', 'user_id', 'device_id', 'table_name', 'record_id',
    'record_uuid', 'action', 'local_version', 'sync_status', 'created_at', 'synced_at'],
  completed.slice(0, 12).map(({ clinician, emr }, i) => {
    const day = `${dateOffset(today, -1 - i)} 15:20:00`;
    const outcome = i < 8 ? 'synced' : i < 10 ? 'conflict' : 'error';
    return [randomUUID(), clinician.user_id, `massive-seed-workstation-${reference(choose(byRole.DOCTOR, i))}`, 'EMR_RECORDS',
      emr, randomUUID(), 'UPDATE', 1, outcome, day, outcome === 'synced' ? day : null];
  }));
}
