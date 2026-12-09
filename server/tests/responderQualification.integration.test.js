import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadDevelopmentFixture } from '../scripts/load-development-fixture.js';
import { test } from 'node:test';
import mysql from 'mysql2/promise';
import express from 'express';
import jwt from 'jsonwebtoken';
import { once } from 'node:events';
import { pool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { qualificationActor, createApplication, changeApplication, applicationDetail, setReviewer, endAppointment, enableQualificationRoster } from '../src/emergency/qualificationService.js';
import { resolveResponderAccess, getResponderAudience } from '../src/emergency/responderAccess.js';
import { seedQualificationDemo } from '../src/emergency/qualificationDemo.js';
import { processResponderQualifications } from '../src/workers/responderQualificationWorker.js';
import { COMPETENCIES } from '../src/emergency/qualificationPolicy.js';
import qualificationsRouter from '../src/routes/responderQualifications.js';
import { JWT_SECRET } from '../src/utils/secrets.js';
import { qualificationTables } from '../src/db/migrations/017-responder-qualifications.js';
import { getWhitelistedTables } from '../src/routes/admin/databaseStudio/schema.js';
import { registerAccountCredentialRoutes } from '../src/routes/admin/accountCredentials.js';
import { registerUserDirectoryRoutes } from '../src/routes/admin/userDirectory.js';
import { registerAccountProfileUpdates } from '../src/routes/admin/userUpdates/profile.js';
import { registerRoleUpdates } from '../src/routes/admin/userUpdates/roles.js';
import { authenticateToken } from '../src/auth/middleware.js';
import { requireRoles } from '../src/middleware/rbac.js';
const skip = !process.env.VALETUDO_MIGRATION_TEST_PORT && 'Set VALETUDO_MIGRATION_TEST_PORT to use disposable MySQL databases';
test('qualification lifecycle, concurrent decisions, privacy, renewal and development scenarios', { skip }, async (t) => {
    const database = 'vhl_qualification_test_' + randomUUID().replaceAll('-', '');
    const options = { host: '127.0.0.1', port: Number(process.env.VALETUDO_MIGRATION_TEST_PORT), user: process.env.DB_USER || 'root', password: process.env.VALETUDO_MIGRATION_TEST_PASSWORD || process.env.DB_PASSWORD };
    const admin = await mysql.createConnection({ ...options, multipleStatements: true });
    const db = mysql.createPool({ ...options, database, connectionLimit: 6 });
    let server;
    t.after(async () => { if (server) {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    } t.mock.restoreAll(); await db.end(); if (!/^vhl_qualification_test_[a-f0-9]+$/.test(database))
        throw Error('Unsafe test database name'); await admin.query('DROP DATABASE IF EXISTS ??', [database]); await admin.end(); await pool.end(); });
    await loadDevelopmentFixture(admin, database);
    await runMigrations(db);
    t.mock.method(pool, 'query', (...args) => db.query(...args));
    t.mock.method(pool, 'getConnection', () => db.getConnection());
    const visibleTables = (await getWhitelistedTables()).map(({ tableName }) => tableName.toUpperCase());
    assert.ok(visibleTables.includes('USERS'));
    assert.ok(!visibleTables.some(table => table === 'AUDIT_CHAIN_STATE' || table.startsWith('RESPONDER_')));
    const stored = new Map();
    const app = express();
    app.use(express.json());
    const accountRouter = express.Router();
    accountRouter.use(authenticateToken, requireRoles('ADMIN'));
    registerAccountCredentialRoutes(accountRouter);
    registerUserDirectoryRoutes(accountRouter);
    registerAccountProfileUpdates(accountRouter);
    registerRoleUpdates(accountRouter);
    app.use('/api/admin', accountRouter);
    app.use('/qualifications', qualificationsRouter(null, {
        async uploadToS3({ buffer, key }) { stored.set(key, buffer); }, async getBufferFromS3(key) { return stored.get(key); }, async deleteFromS3(key) { stored.delete(key); },
    }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const request = async (userId, path, method = 'GET', body, claimedRoles) => {
        const [rows] = await db.query('SELECT r.code FROM USER_ROLES ur JOIN ROLES r USING (role_id) WHERE ur.user_id = ?', [userId]);
        const token = jwt.sign({ session_version: 1, jti: randomUUID(), purpose: 'HEALTHLINK_SESSION', auth_method: 'desktop_password', user_id: userId,
            roles: claimedRoles ?? rows.map(row => row.code) }, JWT_SECRET, { expiresIn: '5m' });
        const route = path.startsWith('/api/admin/') ? path : '/qualifications' + path;
        return fetch(`http://127.0.0.1:${server.address().port}${route}`, { method,
            headers: { Authorization: 'Bearer ' + token, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
            body: body == null ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
    };
    assert.equal((await request(12, '/reviewers', 'GET', undefined, ['ADMIN'])).status, 401, 'A stale ADMIN session is invalid');
    assert.equal((await request(12, '/me')).status, 200);
    assert.equal((await resolveResponderAccess(5)).tier, 'community');
    assert.equal((await resolveResponderAccess(12)).authorized, false);
    assert.equal((await resolveResponderAccess(1)).authorized, false);
    assert.equal((await resolveResponderAccess(3)).tier, 'clinical');
    const before = await db.query('SELECT COUNT(*) AS count FROM RESPONDER_APPLICATIONS');
    await db.query('SELECT settings_id FROM RESPONDER_QUALIFICATION_SETTINGS WHERE settings_id=1');
    const cx = await db.getConnection();
    try {
        await cx.beginTransaction();
        await seedQualificationDemo(cx);
        await seedQualificationDemo(cx);
        await cx.commit();
    }
    finally {
        cx.release();
    }
    assert.equal((await db.query('SELECT COUNT(*) AS count FROM RESPONDER_APPLICATIONS'))[0][0].count, before[0][0].count);
    const [[pending]] = await db.query('SELECT * FROM RESPONDER_APPLICATIONS WHERE user_id=12');
    await assert.rejects(createApplication(12, { requestedLevel: 'community' }), /open application/);
    await assert.rejects(applicationDetail(pending.application_id, await qualificationActor(5)), /private/);
    const assessment = { identityVerified: true, affiliationVerified: true, orientationCompleted: true, professionalCredentialsVerified: false, assessor: 'Synthetic demo data', assessmentDate: new Date().toISOString().slice(0, 10), method: 'Clinic practical assessment', notes: 'Synthetic demo data: practical return demonstration.', result: 'passed', competencies: Object.fromEntries(COMPETENCIES.map(k => [k, true])) };
    await assert.rejects(changeApplication(1, pending.application_id, { revision: pending.revision, action: 'approve', assessment, reason: 'Admin cannot qualify' }), /designated clinic reviewer/);
    const [[{count: initialEvents}]] = await db.query('SELECT COUNT(*) AS count FROM RESPONDER_QUALIFICATION_EVENTS WHERE application_id=?',[pending.application_id]);
    for (const action of ['save_assessment','approve','needs_information','training_required','reject']) {
        const denied=await request(2,`/applications/${pending.application_id}`,'PATCH',{revision:pending.revision,action,assessment,reason:'Attempt to bypass Start review.'});
        assert.equal(denied.status,409,action+' cannot skip Start review');
        assert.match((await denied.json()).error,/Start review/);
    }
    const evidenceUpload=()=>{
        const file=new FormData();file.append('file',new Blob(['%PDF-1.4 synthetic reviewer evidence'],{type:'application/pdf'}),'review-assessment.pdf');return file;
    };
    assert.equal((await request(2,`/applications/${pending.application_id}/evidence`,'POST',evidenceUpload())).status,403);
    assert.equal((await request(2,`/applications/${pending.application_id}`)).status,200,'Reviewers may inspect submitted applications');
    let [[row]] = await db.query('SELECT * FROM RESPONDER_APPLICATIONS WHERE application_id=?', [pending.application_id]);
    assert.equal(row.status,'submitted');assert.equal(row.revision,pending.revision);assert.equal(row.assessment,null);
    assert.equal((await db.query('SELECT COUNT(*) AS count FROM RESPONDER_QUALIFICATION_EVENTS WHERE application_id=?',[pending.application_id]))[0][0].count,initialEvents,'Rejected bypasses leave no decision history');
    assert.equal((await request(2,`/applications/${row.application_id}`,'PATCH',{revision:row.revision,action:'start_review',assessment})).status,200);
    [[row]] = await db.query('SELECT * FROM RESPONDER_APPLICATIONS WHERE application_id=?',[row.application_id]);
    assert.equal(row.status,'under_review');assert.equal(row.reviewed_by,2);assert.equal(row.assessment,null,'Starting review must not save assessment input');
    await assert.rejects(changeApplication(3,row.application_id,{revision:row.revision,action:'start_review'}),/already started/);
    assert.equal((await request(2,`/applications/${row.application_id}/evidence`,'POST',evidenceUpload())).status,201,'A reviewer can attach evidence after starting review');
    [[row]] = await db.query('SELECT * FROM RESPONDER_APPLICATIONS WHERE application_id=?',[row.application_id]);
    await changeApplication(2,row.application_id,{revision:row.revision,action:'needs_information',reason:'Please clarify your campus affiliation.'});
    [[row]] = await db.query('SELECT * FROM RESPONDER_APPLICATIONS WHERE application_id=?',[row.application_id]);
    await changeApplication(12, row.application_id, { revision: row.revision, action: 'submit', requestedLevel: 'community', affiliation: 'Synthetic campus', trainingHistory: 'Requesting supervised campus assessment', acceptResponsibilities: true });
    [[row]] = await db.query('SELECT * FROM RESPONDER_APPLICATIONS WHERE application_id=?', [row.application_id]);
    await assert.rejects(changeApplication(2,row.application_id,{revision:row.revision,action:'approve',assessment,reason:'Attempt to skip review after resubmission.'}),/Start review/);
    await changeApplication(2,row.application_id,{revision:row.revision,action:'start_review'});
    [[row]] = await db.query('SELECT * FROM RESPONDER_APPLICATIONS WHERE application_id=?',[row.application_id]);
    for (const action of ['needs_information', 'training_required', 'reject']) {
        await assert.rejects(changeApplication(2, row.application_id, { revision: row.revision, action, reason: ' ' }), /Decision or requested changes is required/);
    }
    await assert.rejects(changeApplication(2, row.application_id, { revision: row.revision, action: 'approve', assessment: { ...assessment, notes: '' } }), /Assessment notes is required/);
    const competing = await Promise.allSettled([2, 3].map(id => changeApplication(id, row.application_id, { revision: row.revision, action: 'approve', assessment })));
    assert.equal(competing.filter(x => x.status === 'fulfilled').length, 1);
    const approved = await applicationDetail(row.application_id, await qualificationActor(2));
    assert.equal(approved.decision_reason, null);
    assert.equal(approved.assessment.notes, assessment.notes);
    assert.equal((await resolveResponderAccess(12)).authorized, true);
    const renewal = await createApplication(12, { requestedLevel: 'community' });
    assert.equal((await resolveResponderAccess(12)).authorized, true, 'Opening renewal preserves valid appointment');
    const file = new FormData();
    file.append('file', new Blob(['%PDF-1.4 synthetic evidence'], { type: 'application/pdf' }), 'assessment.pdf');
    const uploaded = await request(12, `/applications/${renewal.applicationId}/evidence`, 'POST', file);
    assert.equal(uploaded.status, 201);
    const evidenceId = (await uploaded.json()).evidenceId;
    assert.ok([...stored.values()][0].toString().startsWith('enc:v2:'), 'Evidence must be encrypted at rest');
    assert.equal((await request(5, `/evidence/${evidenceId}`)).status, 403);
    assert.equal((await request(1, `/evidence/${evidenceId}`)).status, 200);
    const download = await request(12, `/evidence/${evidenceId}`);
    assert.equal(await download.text(), '%PDF-1.4 synthetic evidence');
    assert.match(download.headers.get('content-disposition'), /^attachment/);
    const spoof = new FormData();
    spoof.append('file', new Blob(['<script>bad</script>'], { type: 'application/pdf' }), 'fake.pdf');
    assert.equal((await request(12, `/applications/${renewal.applicationId}/evidence`, 'POST', spoof)).status, 415);
    await changeApplication(12, renewal.applicationId, { revision: 2, action: 'withdraw' });
    const [[appointment]] = await db.query('SELECT * FROM RESPONDER_APPOINTMENTS WHERE user_id=12 ORDER BY appointment_id DESC LIMIT 1');
    await endAppointment(1, appointment.appointment_id, { status: 'revoked', reason: 'Synthetic revocation scenario.' });
    assert.equal((await resolveResponderAccess(12)).authorized, false);
    assert.ok(!(await getResponderAudience()).some(u => u.userId === 12));
    await assert.rejects(setReviewer(1, 5, true), /nurse or doctor/);
    await setReviewer(1, 2, false);
    assert.equal((await qualificationActor(2)).reviewer, false);
    await setReviewer(1, 2, true);
    const own = await createApplication(2, { requestedLevel: 'staff' });
    await changeApplication(2, own.applicationId, { revision: 1, action: 'submit', requestedLevel: 'staff', affiliation: 'Clinic', trainingHistory: 'Assessment renewal', acceptResponsibilities: true });
    await assert.rejects(changeApplication(2, own.applicationId, { revision: 2, action: 'approve', assessment, reason: 'Self review' }), /own application/);
    const nomination = await createApplication(2, { userId: 7, requestedLevel: 'community' });
    await assert.rejects(changeApplication(7, nomination.applicationId, { revision: 1, action: 'submit', requestedLevel: 'community', affiliation: 'Campus', trainingHistory: 'Assessment requested', acceptResponsibilities: true }), /Accept the nomination/);
    await changeApplication(7, nomination.applicationId, { revision: 1, action: 'accept_nomination', acceptResponsibilities: true });
    await changeApplication(7, nomination.applicationId, { revision: 2, action: 'submit', requestedLevel: 'community', affiliation: 'Campus', trainingHistory: 'Assessment requested', acceptResponsibilities: true });
    await changeApplication(2, nomination.applicationId, { revision: 3, action: 'start_review' });
    await changeApplication(2, nomination.applicationId, { revision: 4, action: 'training_required', reason: 'Complete the practical drill.' });
    await assert.rejects(changeApplication(2, nomination.applicationId, { revision: 5, action: 'approve', assessment, reason: 'Bypass training' }), /must submit/);
    await changeApplication(7, nomination.applicationId, { revision: 5, action: 'submit', requestedLevel: 'community', affiliation: 'Campus', trainingHistory: 'Training completed', acceptResponsibilities: true });
    await assert.rejects(changeApplication(2, nomination.applicationId, { revision: 6, action: 'reject', reason: 'Attempt to skip review.' }),/Start review/);
    await changeApplication(2, nomination.applicationId, { revision: 6, action: 'start_review' });
    await changeApplication(2, nomination.applicationId, { revision: 7, action: 'reject', reason: 'Assessment incomplete.' });
    await db.query('UPDATE RESPONDER_APPOINTMENTS SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE user_id=5');
    assert.equal((await resolveResponderAccess(5)).authorized, false, 'Access expiry does not await worker');
    await processResponderQualifications();
    assert.equal((await resolveResponderAccess(5)).appointmentStatus, 'expired');
    await db.query('UPDATE RESPONDER_APPOINTMENTS SET expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 6 DAY) WHERE user_id=3');
    await processResponderQualifications();
    await processResponderQualifications();
    assert.equal((await db.query("SELECT COUNT(*) AS count FROM RESPONDER_QUALIFICATION_NOTICES WHERE user_id=3 AND notice_key LIKE '%:reminder:7'"))[0][0].count, 1);
    await enableQualificationRoster(1);
    await db.query('DELETE FROM USER_ROLES WHERE user_id=3');
    assert.equal((await resolveResponderAccess(3)).authorized, false, 'Live role loss prevents staff access');
    const create = (actor, role, name, options = {}) => request(actor, '/api/admin/users', 'POST', {
        first_name: 'Fixture', last_name: 'Account', email: name + '@example.invalid',
        password: 'Synthetic test 72! credential', role_code: role,
        license_no: ['NURSE', 'DOCTOR', 'DENTIST'].includes(role) ? 'SYNTHETIC-' + name : null, ...options,
    });
    const createId = async (...args) => {
        const response = await create(...args);
        const body = await response.json();
        assert.equal(response.status, 201, body.error);
        return body.userId;
    };
    const limitedAdmin = await createId(1, 'ADMIN', 'limited', { admin_permissions: ['USERS_MANAGE'] });
    const responderAdmin = await createId(1, 'ADMIN', 'responder-admin', { admin_permissions: ['USERS_MANAGE', 'RESPONDERS_MANAGE'] });
    const forbidden = await create(limitedAdmin, 'EMERGENCY_RESPONDER', 'denied-emergency');
    assert.equal(forbidden.status, 403);
    assert.match((await forbidden.json()).error, /RESPONDERS_MANAGE/);
    assert.equal((await create(limitedAdmin, 'NURSE', 'denied-nurse', { is_qualified_responder: true })).status, 403);
    assert.equal((await create(1, 'STUDENT', 'denied-student', { is_qualified_responder: true })).status, 400);
    assert.equal((await create(1, 'DOCTOR', 'invalid-toggle', { is_qualified_responder: 'true' })).status, 400);
    const emergencyId = await createId(1, 'EMERGENCY_RESPONDER', 'emergency', { is_qualified_responder: false });
    const dentistId = await createId(responderAdmin, 'DENTIST', 'dentist', { is_qualified_responder: true });
    const nurseId = await createId(limitedAdmin, 'NURSE', 'nurse', { is_qualified_responder: false });
    const doctorId = await createId(1, 'DOCTOR', 'doctor');
    const suspendedId = await createId(1, 'EMERGENCY_RESPONDER', 'inactive', { is_active: false });
    assert.equal((await resolveResponderAccess(emergencyId)).tier, 'clinical');
    assert.equal((await resolveResponderAccess(dentistId)).tier, 'clinical');
    assert.equal((await resolveResponderAccess(suspendedId)).appointmentStatus, 'suspended');
    const directoryResponse = await request(1, '/api/admin/users');
    assert.equal(directoryResponse.status, 200);
    const directory = await directoryResponse.json();
    assert.equal(directory.find(user => user.id === emergencyId).is_qualified_responder, true);
    assert.equal(directory.find(user => user.id === nurseId).is_qualified_responder, false);
    // Exercise staged legacy delivery as well as the enforced roster.
    await db.query('UPDATE RESPONDER_QUALIFICATION_SETTINGS SET enforced=0 WHERE settings_id=1');
    const audience = await getResponderAudience();
    for (const id of [nurseId, doctorId, suspendedId]) {
        assert.equal((await resolveResponderAccess(id)).authorized, false);
        assert.ok(!audience.some(user => user.userId === id));
    }
    assert.ok(audience.some(user => user.userId === emergencyId && user.tier === 'clinical'));
    const [[assignment]] = await db.query(`SELECT a.source, a.assessment, p.appointment_id, p.approved_by
        FROM RESPONDER_APPLICATIONS a JOIN RESPONDER_APPOINTMENTS p USING (application_id) WHERE a.user_id=?`, [emergencyId]);
    assert.equal(assignment.source, 'staff_assignment');
    assert.equal(assignment.assessment, null);
    assert.equal(assignment.approved_by, 1);
    await endAppointment(1, assignment.appointment_id, { status: 'revoked', reason: 'Staff assignment ended.' });
    assert.equal((await resolveResponderAccess(emergencyId)).authorized, false);

    const edit = (actor, id, name, options = {}) => request(actor, `/api/admin/users/${id}`, 'PUT', {
        first_name: 'Fixture', last_name: 'Edited', email: name + '@example.invalid', ...options,
    });
    assert.equal((await edit(1, suspendedId, 'inactive', { role_code: 'EMERGENCY_RESPONDER', is_active: true })).status, 200);
    assert.equal((await resolveResponderAccess(suspendedId)).tier, 'clinical', 'Activation completes an initial assignment for an inactive account');
    assert.equal((await edit(1, emergencyId, 'emergency', { role_code: 'EMERGENCY_RESPONDER' })).status, 200);
    assert.equal((await resolveResponderAccess(emergencyId)).appointmentStatus, 'revoked', 'Routine edits preserve revocation');
    assert.equal((await edit(limitedAdmin, nurseId, 'nurse', { is_qualified_responder: true })).status, 403);
    assert.equal((await edit(1, nurseId, 'nurse', { is_qualified_responder: 'true' })).status, 400);
    assert.equal((await edit(responderAdmin, nurseId, 'nurse', { is_qualified_responder: true })).status, 200);
    const nurseAccess = await resolveResponderAccess(nurseId);
    assert.equal(nurseAccess.tier, 'clinical');
    assert.equal((await edit(1, nurseId, 'nurse', { is_qualified_responder: true })).status, 200);
    assert.equal((await resolveResponderAccess(nurseId)).expiresAt, nurseAccess.expiresAt, 'Repeated saves keep the existing appointment term');
    assert.equal((await edit(limitedAdmin, nurseId, 'nurse', { is_qualified_responder: false })).status, 403);
    assert.equal((await edit(1, nurseId, 'nurse', { is_qualified_responder: false })).status, 200);
    assert.equal((await resolveResponderAccess(nurseId)).appointmentStatus, 'revoked');
    assert.ok(!(await getResponderAudience()).some(user => user.userId === nurseId));
    assert.equal((await edit(1, nurseId, 'nurse', { is_qualified_responder: true })).status, 200);
    assert.equal((await resolveResponderAccess(nurseId)).tier, 'clinical');

    await db.query('UPDATE USERS SET requires_responder_appointment=0 WHERE user_id=?', [doctorId]);
    assert.equal((await resolveResponderAccess(doctorId)).authorized, true, 'Older doctor accounts retain staged role-based access');
    assert.equal((await edit(1, doctorId, 'doctor', { is_qualified_responder: false })).status, 200);
    assert.equal((await resolveResponderAccess(doctorId)).authorized, false, 'Turning the switch off removes staged role-based access');
    assert.equal((await edit(limitedAdmin, doctorId, 'doctor', { role_code: 'EMERGENCY_RESPONDER' })).status, 403);
    const changeRole = (actor, id) => request(actor, `/api/admin/users/${id}/role`, 'PATCH', { role_code: 'EMERGENCY_RESPONDER' });
    assert.equal((await changeRole(limitedAdmin, doctorId)).status, 403);
    assert.equal((await changeRole(responderAdmin, doctorId)).status, 200);
    assert.equal((await resolveResponderAccess(doctorId)).tier, 'clinical', 'Promoting to Emergency Responder qualifies the account');

    const legacyResponderId = await createId(1, 'NON_TEACHING', 'legacy-responder');
    await db.query(`UPDATE USER_ROLES SET role_id=(SELECT role_id FROM ROLES WHERE code='EMERGENCY_RESPONDER') WHERE user_id=?`, [legacyResponderId]);
    assert.equal((await resolveResponderAccess(legacyResponderId)).isQualifiedResponder, false);
    assert.equal((await edit(1, legacyResponderId, 'legacy-responder', { role_code: 'EMERGENCY_RESPONDER' })).status, 200);
    assert.equal((await resolveResponderAccess(legacyResponderId)).isQualifiedResponder, true, 'Saving an existing responder creates an initial assignment');
    // Rehearse an installation that genuinely predates qualification tables.
    for (const sql of [...qualificationTables].reverse()) {
        const table=sql.match(/EXISTS (\w+)/)[1];
        await db.query('DROP TABLE ??',[table]);
    }
    await db.query("INSERT IGNORE INTO USER_ROLES (user_id,role_id) SELECT 3,role_id FROM ROLES WHERE code='NURSE'");
    await db.query('UPDATE USERS SET is_qualified_responder=1 WHERE user_id=5');
    // Leave version 016 in place to simulate upgrading an existing Stage1 database.
    const [[auditMigration]] = await db.query('SELECT * FROM SCHEMA_MIGRATIONS WHERE version = 16');
    await db.query('DELETE FROM SCHEMA_MIGRATIONS WHERE version >= 17');
    await db.query('ALTER TABLE USERS DROP COLUMN requires_responder_appointment');
    assert.equal(await runMigrations(db), 11);
    const [ledger] = await db.query('SELECT * FROM SCHEMA_MIGRATIONS WHERE version >= 16 ORDER BY version');
    assert.deepEqual(ledger[0], auditMigration);
    assert.equal(ledger[1].version, 17);
    assert.ok(ledger[1].applied_at);
    assert.equal(await runMigrations(db), 0);
    assert.equal((await db.query('SELECT enforced FROM RESPONDER_QUALIFICATION_SETTINGS'))[0][0].enforced,0);
    assert.equal((await db.query('SELECT COUNT(*) AS count FROM RESPONDER_APPOINTMENTS'))[0][0].count,0,'A production upgrade must not fabricate approvals');
    await assert.rejects(enableQualificationRoster(1),/Approve an active response staff roster/);
    const connection=await db.getConnection();
    try {await connection.beginTransaction();await seedQualificationDemo(connection);await seedQualificationDemo(connection);await connection.commit();}
    catch(error){await connection.rollback();throw error;}finally{connection.release();}
    assert.equal((await resolveResponderAccess(5)).tier,'community');
    assert.equal((await resolveResponderAccess(12)).authorized,false);
    assert.equal((await db.query("SELECT COUNT(*) AS count FROM RESPONDER_APPOINTMENTS WHERE starts_at<=UTC_TIMESTAMP(3) AND expires_at<=DATE_ADD(starts_at,INTERVAL 1 YEAR)"))[0][0].count,5,'Fixture dates are UTC even on a Philippine host');
});
