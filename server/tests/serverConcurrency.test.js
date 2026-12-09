// Exercises server lifecycle and concurrent transactions with disposable MySQL.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { loadDevelopmentFixture } from '../scripts/load-development-fixture.js';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server as SocketServer } from 'socket.io';
import { drainServer } from '../src/bootstrap/shutdown.js';
import formularyIngredients from '../src/db/migrations/027-formulary-ingredients.js';

const port = Number(process.env.VALETUDO_MIGRATION_TEST_PORT);
const skip = !port && 'Set VALETUDO_MIGRATION_TEST_PORT to test against disposable MySQL';

// Configure the server fixtures and provision an isolated MySQL schema.
async function fixture(t, connectionLimit = 10) {
  Object.assign(process.env, {
    DB_PASSWORD: 'fixture-password',
    JWT_SECRET: 'fixture-jwt-secret'.repeat(3),
    ENCRYPTION_KEY: 'fixture-encryption-key'.repeat(3),
    ENCRYPTION_SALT: 'fixture-encryption-salt',
    S3_ACCESS_KEY: 'fixture-access',
    S3_SECRET_KEY: 'fixture-secret',
    SMTP_HOST: '',
  });
  const options = { host: '127.0.0.1', port, user: 'root', password: process.env.VALETUDO_MIGRATION_TEST_PASSWORD || '' };
  const database = 'vhl_concurrency_test_' + randomUUID().replaceAll('-', '');
  const admin = await mysql.createConnection({ ...options, multipleStatements: true });
  const databasePool = mysql.createPool({ ...options, database, connectionLimit });
  // Close the fixture pool and remove the disposable schema after the test.
  t.after(async () => {
    await databasePool.end();
    try {
      await admin.query('DROP DATABASE IF EXISTS ??', [database]);
    } finally {
      await admin.end();
    }
  });
  await loadDevelopmentFixture(admin, database);
  const { pool } = await import('../src/db/pool.js');
  t.mock.method(pool, 'getConnection', databasePool.getConnection.bind(databasePool));
  t.mock.method(pool, 'query', databasePool.query.bind(databasePool));
  return databasePool;
}

// Temporarily simulate an installation without local Firebase credentials.
async function withoutFirebaseCredentials(t, load) {
  const keyPath = fileURLToPath(new URL('../serviceAccountKey.json', import.meta.url));
  const existsSync = fs.existsSync;
  // Hide the Firebase service-account file from the selected fixture import.
  const hideKey = t.mock.method(fs, 'existsSync', filename => filename !== keyPath && existsSync(filename));
  try {
    return await load();
  } finally {
    hideKey.mock.restore();
  }
}

// Mount the real API on a fixture listener with mocked realtime delivery.
async function mountedApi(t) {
  // Load the API while Firebase credentials are hidden.
  const { createApp, mountApiRoutes } = await withoutFirebaseCredentials(t, () => import('../src/app.js'));
  const app = createApp();
  const emit = t.mock.fn();
  const { computeAnalyticsAggregates } = await import('../src/analytics/summary.js');
  const { pool } = await import('../src/db/pool.js');
  mountApiRoutes(app, { emit, to: () => ({ emit }), in: () => ({ disconnectSockets() {} }) }, {
    readAnalyticsSnapshot: async () => ({ asOf: Date.now(), data: await computeAnalyticsAggregates(pool) }),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // Register cleanup for the fixture HTTP listener.
  t.after(() => new Promise(/* Wait for the fixture HTTP listener to finish closing. */ resolve => server.close(resolve)));

  // Send an authenticated request to the mounted fixture API.
  const request = (path, { userId = 2, roles = ['DOCTOR'], method = 'GET', json, body, token, headers = {}, timeout = 7_000 } = {}) => {
    token ??= jwt.sign({ session_version: 1, jti: crypto.randomUUID(), purpose: 'HEALTHLINK_SESSION', auth_method: 'desktop_password', user_id: userId, roles }, process.env.JWT_SECRET, { expiresIn: '5m' });
    return fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method,
      signal: AbortSignal.timeout(timeout),
      headers: { authorization: 'Bearer ' + token, ...(body ? {} : { 'content-type': 'application/json' }), ...headers },
      body: json === undefined ? body : JSON.stringify(json),
    });
  };
  return { request, emit };
}

test('parallel bookings enforce slot capacity and the following recovery hour', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const [[{ day }]] = await db.query("SELECT DATE_FORMAT(CURRENT_DATE + INTERVAL 2 DAY, '%Y-%m-%d') AS day");
  const book = hour => request('/appointments', { userId: 5, roles: ['STUDENT'], method: 'POST',
    json: { doctor_user_id: 2, date_time: day + ' ' + hour, appointment_type: 'Prescription refill' } });
  const attempts = await Promise.all(Array.from({ length: 8 }, () => book('08:00:00')));
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 201, 201, 409, 409, 409, 409, 409]);
  const recovery = await book('09:00:00');
  assert.equal(recovery.status, 409);
  assert.match((await recovery.json()).error, /recovery buffer/);
  const [[audit]] = await db.query("SELECT COUNT(*) AS n FROM AUDIT_LOGS WHERE table_affected = 'APPOINTMENTS'");
  assert.equal(audit.n, 3);
});

test('parallel check-ins emit once and persist one queue ticket', { skip }, async t => {
  const db = await fixture(t);
  const { request, emit } = await mountedApi(t);
  await db.query("INSERT INTO APPOINTMENTS (appointment_id, patient_user_id, doctor_user_id, date_time, appointment_type) VALUES (1, 5, 2, NOW(), 'Medical')");
  const check = () => request('/appointments/1/checkin', { userId: 3, roles: ['NURSE'], method: 'POST', json: {} });
  const attempts = await Promise.all([check(), check()]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [200, 409]);
  const [[queue]] = await db.query('SELECT COUNT(*) AS n FROM QUEUE WHERE appointment_id = 1');
  assert.equal(queue.n, 1);
  assert.equal(emit.mock.calls.filter(call => call.arguments[0] === 'queue:updated').length, 1);
});

test('administrator qualification and archival share a one-connection pool', { skip }, async t => {
  const db = await fixture(t, 1);
  const { request } = await mountedApi(t);
  await db.query("INSERT INTO USER_ROLES (user_id, role_id) SELECT 4, role_id FROM ROLES WHERE code = 'ADMIN'");
  const caller = { userId: 1, roles: ['ADMIN'] };
  const legacy = await request('/admin/users/4/qualified-responder', { ...caller, method: 'PUT', json: { is_qualified_responder: false } });
  assert.equal(legacy.status, 409);
  assert.equal((await legacy.json()).code, 'QUALIFICATION_WORKFLOW_REQUIRED');

  const [[{ appointment_id }]] = await db.query('SELECT appointment_id FROM RESPONDER_APPOINTMENTS WHERE user_id = 4');
  const revoke = await request('/responder-qualifications/appointments/' + appointment_id + '/end', {
    ...caller, method: 'POST', json: { status: 'revoked', reason: 'Fixture revocation' },
  });
  assert.equal(revoke.status, 200);
  const [[{ status }]] = await db.query('SELECT status FROM RESPONDER_APPOINTMENTS WHERE appointment_id = ?', [appointment_id]);
  assert.equal(status, 'revoked');
  const archive = await request('/admin/users/4', { ...caller, method: 'DELETE' });
  assert.equal(archive.status, 200);
});

test('no-show batch updates other appointments while an eligible row is locked', { skip }, async t => {
  const db = await fixture(t);
  const { markDueAppointmentsNoShow } = await import('../src/appointments/noShow.js');
  await db.query('INSERT INTO APPOINTMENTS (patient_user_id, doctor_user_id, date_time, appointment_type) VALUES ' +
    Array(100).fill("(5, 2, NOW() - INTERVAL 2 HOUR, 'Medical')").join(','));
  const blocker = await db.getConnection();
  try {
    await blocker.beginTransaction();
    await blocker.query('SELECT appointment_id FROM APPOINTMENTS WHERE appointment_id = 1 FOR UPDATE');
    const changed = await markDueAppointmentsNoShow(15);
    assert.equal(changed.length, 99);
    assert(!changed.includes(1));
  } finally { await blocker.rollback(); blocker.release(); }
  assert.deepEqual(await markDueAppointmentsNoShow(15), [1]);
});

// Seed checked-in appointments for concurrent queue and encounter scenarios.
async function insertCheckedInAppointments(db) {
  await db.query(`INSERT INTO APPOINTMENTS (appointment_id, patient_user_id, doctor_user_id, date_time, appointment_type, status)
    VALUES (1, 5, 2, NOW(), 'Medical', 'checked_in'), (2, 7, 2, NOW(), 'Medical', 'checked_in')`);
  await db.query(`INSERT INTO QUEUE (queue_id, patient_user_id, appointment_id, queue_date, queue_number)
    VALUES (1, 5, 1, CURDATE(), 1), (2, 7, 2, CURDATE(), 2)`);
}

test('concurrent SOS retries share one audited alert and one dispatch lease', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const { dispatchPendingSos } = await import('../src/emergency/sosDispatch.js');
  const payload = { client_sos_id: '9'.repeat(32), latitude: 16.0298, longitude: 120.2285 };
  const submit = (json, userId = 5) => request('/emergency/sos/requests', { userId, roles: [userId === 7 ? 'FACULTY' : 'STUDENT'], method: 'POST', json });
  const responses = await Promise.all([submit(payload), submit(payload)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
  const receipts = await Promise.all(responses.map(response => response.json()));
  assert.equal(receipts[0].alertId, receipts[1].alertId);
  assert.equal((await submit({ ...payload, latitude: 16.03 })).status, 409);
  const [[audit]] = await db.query("SELECT COUNT(*) AS n FROM AUDIT_LOGS WHERE table_affected = 'EMERGENCY_ALERTS'");
  assert.equal(Number(audit.n), 1);

  const packets = [];
  const io = { to: room => ({ emit: (event, data) => packets.push({ room, event, data }) }) };
  await Promise.all([dispatchPendingSos(io), dispatchPendingSos(io)]);
  assert.ok(packets.length > 0);
  assert.equal(new Set(packets.map(packet => packet.room)).size, packets.length);
  assert.ok(packets.every(packet => packet.event === 'emergency:new_alert' && packet.data.alertId === receipts[0].alertId));
  const [[alert]] = await db.query('SELECT dispatch_after FROM EMERGENCY_ALERTS WHERE alert_id = ?', [receipts[0].alertId]);
  assert.equal(alert.dispatch_after, null);

  const otherAccount = await submit(payload, 7);
  assert.equal(otherAccount.status, 201);
  assert.notEqual((await otherAccount.json()).alertId, receipts[0].alertId);
});

test('SOS delivery and the active roster preserve the reported instant across time zones', { skip }, async t => {
  const db = await fixture(t, 1);
  const reportedAt = '2026-11-20T16:05:00.000Z';
  const mysqlZone = new Date(reportedAt).getTimezoneOffset() === 0 ? '+08:00' : '+00:00';
  await db.query('SET time_zone = ?', [mysqlZone]);
  await db.query('SET timestamp = ?', [Date.parse(reportedAt) / 1000]);
  const [result] = await db.query(`INSERT INTO EMERGENCY_ALERTS (user_id, location, dispatch_after)
    VALUES (5, ST_GeomFromText('POINT(0 0)', 4326), NOW(3))`);
  const { request, emit } = await mountedApi(t);
  const { dispatchPendingSos } = await import('../src/emergency/sosDispatch.js');

  await dispatchPendingSos({ to: () => ({ emit }) });
  const packets = emit.mock.calls.map(({ arguments: args }) => args).filter(([event]) => event === 'emergency:new_alert');
  assert.ok(packets.length > 0);
  for (const [, payload] of packets) {
    assert.equal(payload.alertId, result.insertId);
    assert.equal(payload.createdAt, reportedAt);
  }
  const active = await request('/emergency/active');
  assert.equal(active.status, 200);
  const [alert] = await active.json();
  assert.equal(alert.alert_id, result.insertId);
  assert.equal(alert.created_at, reportedAt);
});

// Verify that shutdown waits for both HTTP and workers before closing shared dependencies.
test('shutdown waits for both HTTP and workers before closing shared dependencies', async () => {
  const workers = Promise.withResolvers();
  const http = Promise.withResolvers();
  let dependenciesClosed = false;
  const stopping = drainServer({
    io: { /* Delay listener closure until the test releases the HTTP promise. */ close: async callback => { await http.promise; callback(); } },
    // Hold worker shutdown pending until the test releases the worker promise.
    stopWorkers: () => workers.promise,
    // Mark shared dependencies as closed so the test can verify drain order.
    closeDependencies() { dependenciesClosed = true; },
  });
  http.resolve();
  await setImmediate();
  assert.equal(dependenciesClosed, false);
  workers.resolve();
  await stopping;
  assert.equal(dependenciesClosed, true);
});

// Verify that startup waits for dependency checks and closes the Socket.IO HTTP listener.
test('startup waits for dependency checks and closes the Socket.IO HTTP listener', { skip }, async t => {
  await fixture(t);
  // Load the startup module with Firebase disabled for this fixture.
  const { startServer } = await withoutFirebaseCredentials(t, () => import('../src/bootstrap/startup.js'));
  const { redis } = await import('../src/utils/redisClient.js');
  const { s3 } = await import('../src/utils/s3Vault.js');
  const redisCheck = Promise.withResolvers();
  const objectCheck = Promise.withResolvers();
  const started = Promise.withResolvers();
  // Hold the Redis startup check pending under the test's control.
  t.mock.method(redis, 'connect', () => redisCheck.promise);
  // Signal that the storage check started and hold it pending under the test's control.
  t.mock.method(s3, 'send', () => {
    started.resolve();
    return objectCheck.promise;
  });
  const previousPort = process.env.PORT;
  process.env.PORT = '0';
  // Restore the previous port setting after the startup test.
  t.after(() => {
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
  });

  const server = createServer();
  const io = new SocketServer(server);
  const startup = startServer(server, { io, isHttps: false, signal: new AbortController().signal });
  await Promise.race([started.promise, startup]);
  assert.equal(server.listening, false);
  redisCheck.resolve();
  await setImmediate();
  assert.equal(server.listening, false);
  objectCheck.resolve();
  const stopWorkers = await startup;
  assert.equal(server.listening, true);
  // Assert that the listener closed before dependency cleanup.
  await drainServer({ io, stopWorkers, closeDependencies() { assert.equal(server.listening, false); } });
});

// Verify that prescription expiry skips a row being cancelled and audits only its committed transition.
test('prescription expiry skips a row being cancelled and audits only its committed transition', { skip }, async t => {
  const db = await fixture(t);
  const { expireDuePrescriptions } = await import('../src/documents/prescriptions/expirePrescriptions.js');
  await db.query("INSERT INTO EMR_RECORDS (emr_id, patient_user_id, doctor_user_id, chief_complaint, diagnosis) VALUES (1, 1, 2, 'fixture', 'fixture')");
  await db.query(`INSERT INTO PRESCRIPTIONS
    (prescription_id, emr_id, patient_user_id, doctor_user_id, issued_at, expires_at, qr_token)
    VALUES (1, 1, 1, 2, NOW() - INTERVAL 3 DAY, CURDATE(), 'fixture-1'),
           (2, 1, 1, 2, NOW() - INTERVAL 3 DAY, CURDATE(), 'fixture-2')`);
  await db.query(`INSERT INTO PRESCRIPTION_ITEMS (prescription_id, dosage, frequency, duration_days)
    VALUES (1, 'fixture', 'fixture', 1), (2, 'fixture', 'fixture', 1)`);
  const cancelling = await db.getConnection();
  try {
    await cancelling.beginTransaction();
    await cancelling.query("UPDATE PRESCRIPTIONS SET status = 'cancelled' WHERE prescription_id = 1");
    assert.deepEqual(await expireDuePrescriptions(), [2]);
    await cancelling.commit();
  } finally {
    await cancelling.rollback();
    cancelling.release();
  }
  assert.deepEqual(await expireDuePrescriptions(), []);
  const [rows] = await db.query('SELECT status FROM PRESCRIPTIONS ORDER BY prescription_id');
  assert.deepEqual(rows.map(/* Extract prescription statuses after the competing expiry and cancellation operations. */ row => row.status), ['cancelled', 'expired']);
  const [audits] = await db.query('SELECT new_value FROM AUDIT_LOGS');
  assert.equal(audits.length, 1);
  const details = typeof audits[0].new_value === 'string' ? JSON.parse(audits[0].new_value) : audits[0].new_value;
  assert.deepEqual(details.prescription_ids, [2]);
});

test('v2 expiry follows Manila midnight even when the database calendar differs', { skip }, async t => {
  const db = await fixture(t);
  const { expireDuePrescriptions } = await import('../src/documents/prescriptions/expirePrescriptions.js');
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-16T15:59:59.999Z') });
  await db.query("INSERT INTO EMR_RECORDS (emr_id, patient_user_id, doctor_user_id, chief_complaint, diagnosis) VALUES (1, 5, 2, 'fixture', 'fixture')");
  await db.query(`INSERT INTO PRESCRIPTIONS
    (prescription_id, emr_id, patient_user_id, doctor_user_id, expires_at, qr_token, contract_version)
    VALUES (1, 1, 5, 2, '2026-11-16', 'fixture-validity-today', 2),
           (2, 1, 5, 2, '2026-11-15', 'fixture-validity-yesterday', 2)`);
  assert.deepEqual(await expireDuePrescriptions(), [2]);
  t.mock.timers.setTime(new Date('2026-11-16T16:00:00Z').getTime());
  assert.deepEqual(await expireDuePrescriptions(), [1]);
  assert.deepEqual(await expireDuePrescriptions(), []);
  assert.deepEqual((await db.query('SELECT status FROM PRESCRIPTIONS ORDER BY prescription_id'))[0].map(row => row.status), ['expired', 'expired']);
});

// Verify that concurrent reminder workers accept an appointment email once.
test('concurrent reminder workers accept an appointment email once', { skip }, async t => {
  const db = await fixture(t);
  // Load the reminder worker without credentials for external push delivery.
  const { sendDueAppointmentReminders } = await withoutFirebaseCredentials(t, () => import('../src/workers/appointmentReminderWorker.js'));
  await db.query(`INSERT INTO APPOINTMENTS (appointment_id, patient_user_id, doctor_user_id, date_time, appointment_type)
    VALUES (1, 1, 2, NOW() + INTERVAL 1 HOUR, 'Medical'), (2, 1, 2, NOW() + INTERVAL 1 HOUR, 'Medical')`);
  await db.query('UPDATE APPOINTMENTS SET deleted_at = NOW() WHERE appointment_id = 2');
  const emit = t.mock.fn();
  const io = { to: t.mock.fn(() => ({ emit })) };
  const delivery = { sendEmail: t.mock.fn(async () => true), sendPush: t.mock.fn(async () => {}) };
  await Promise.all([sendDueAppointmentReminders(io, delivery), sendDueAppointmentReminders(io, delivery)]);
  await sendDueAppointmentReminders(io, delivery);
  assert.equal(delivery.sendEmail.mock.callCount(), 1);
  assert.equal(delivery.sendPush.mock.callCount(), 1);
  assert.deepEqual(io.to.mock.calls[0].arguments, ['user:1']);
  assert.equal(emit.mock.calls[0].arguments[0], 'appointment:reminder:1');
  const [rows] = await db.query('SELECT reminder_sent, last_reminder_lead_minutes FROM APPOINTMENTS ORDER BY appointment_id');
  assert.deepEqual(rows, [
    { reminder_sent: 1, last_reminder_lead_minutes: 1440 }, { reminder_sent: 0, last_reminder_lead_minutes: null },
  ]);
});

// Verify that reminder runs cap each batch and drain the remaining appointments on the next run.
test('reminder runs cap each batch and drain the remaining appointments on the next run', { skip }, async t => {
  const db = await fixture(t);
  // Load the reminder worker without external push credentials for the batch test.
  const { sendDueAppointmentReminders } = await withoutFirebaseCredentials(t, () => import('../src/workers/appointmentReminderWorker.js'));
  const delivery = { sendEmail: t.mock.fn(async () => true), sendPush: async () => {} };
  await db.query(`INSERT INTO APPOINTMENTS (patient_user_id, doctor_user_id, date_time, appointment_type)
    VALUES ` + Array(51).fill("(1, 2, NOW() + INTERVAL 1 HOUR, 'Medical')").join(','));
  const first = await sendDueAppointmentReminders(undefined, delivery);
  assert.deepEqual(first.metrics, { attempted: 50, delivered: 50 });
  const second = await sendDueAppointmentReminders(undefined, delivery);
  assert.deepEqual(second.metrics, { attempted: 1, delivered: 1 });
  assert.equal(delivery.sendEmail.mock.callCount(), 51);
});

test('reminders catch up at the most recent due lead time and only retry or advance pending delivery', { skip }, async t => {
  const db = await fixture(t);
  const { sendDueAppointmentReminders } = await withoutFirebaseCredentials(t, () => import('../src/workers/appointmentReminderWorker.js'));
  await db.query(`INSERT INTO APPOINTMENTS (appointment_id, patient_user_id, doctor_user_id, date_time, appointment_type, reminder_sent, status)
    VALUES (1, 5, 2, NOW() + INTERVAL 3 HOUR, 'Medical', 0, 'scheduled'),
           (2, 7, 2, NOW() + INTERVAL 1 HOUR, 'Medical', 0, 'scheduled'),
           (3, 8, 2, NOW() + INTERVAL 1 HOUR, 'Medical', 1, 'scheduled'),
           (4, 5, 2, NOW() + INTERVAL 1 HOUR, 'Medical', 0, 'cancelled'),
           (5, 5, 2, NOW() - INTERVAL 1 MINUTE, 'Medical', 0, 'scheduled')`);
  const save = leadMinutes => db.query('UPDATE SERVER_POLICY SET revision = revision + 1, overrides = ? WHERE policy_id = 1',
    [JSON.stringify({ appointmentReminderLeadMinutes: leadMinutes })]);
  await save([1440, 120]);
  let failFirst = true;
  const sendEmail = t.mock.fn(async () => {
    if (!failFirst) return true;
    failFirst = false;
    return false;
  });
  const sendPush = t.mock.fn(async () => {});
  const emit = t.mock.fn();
  const io = { to: t.mock.fn(() => ({ emit })) };
  const run = () => sendDueAppointmentReminders(io, { sendEmail, sendPush });
  const leadTimes = async () => (await db.query('SELECT last_reminder_lead_minutes FROM APPOINTMENTS ORDER BY appointment_id'))[0]
    .map(row => row.last_reminder_lead_minutes);

  assert.deepEqual((await run()).metrics, { attempted: 3, delivered: 2 });
  assert.deepEqual((await run()).metrics, { attempted: 1, delivered: 1 });
  assert.deepEqual(await leadTimes(), [1440, 120, 120, null, null]);
  assert.deepEqual(sendPush.mock.calls.map(call => call.arguments[0]).sort(), [5, 7]);

  // Advance the first visit into the shorter window and add an already-due offset
  // longer than reminders previously delivered to the other two patients.
  await db.query('UPDATE APPOINTMENTS SET date_time = NOW() + INTERVAL 70 MINUTE WHERE appointment_id = 1');
  await save([2880, 180, 120]);
  assert.deepEqual((await run()).metrics, { attempted: 1, delivered: 1 });
  assert.deepEqual((await run()).metrics, { attempted: 0, delivered: 0 });
  assert.deepEqual(await leadTimes(), [120, 120, 120, null, null]);
  assert.equal(sendPush.mock.callCount(), 2);
  assert.equal(emit.mock.callCount(), 2);
});

test('Super Admins can preview, save and reset reminder policy with revision checks', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const path = '/admin/server-policy';
  const field = 'appointmentReminderLeadMinutes';
  const admin = { userId: 1, roles: ['ADMIN'] };
  const configured = { version: 0, overrides: { [field]: [120, 1440] } };
  const send = (method, suffix, json) => request(path + suffix, { ...admin, method, json });
  const invalid = await send('POST', '/preview', { version: 0, overrides: { [field]: [15, 15] } });
  assert.equal(invalid.status, 400);
  assert.ok((await invalid.json()).fields[field]);
  assert.equal((await send('POST', '/preview', configured)).status, 200);
  const saved = await send('PUT', '', configured);
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).values[field], [1440, 120]);
  assert.deepEqual((await (await send('GET', '')).json()).values[field], [1440, 120]);
  assert.equal((await send('POST', '/preview', configured)).status, 409);
  assert.equal((await send('PUT', '', configured)).status, 409);
  const reset = await send('PUT', '', { version: 1, overrides: {} });
  assert.equal(reset.status, 200);
  assert.deepEqual((await reset.json()).values[field], [1440]);
  const [[row]] = await db.query('SELECT revision, overrides FROM SERVER_POLICY WHERE policy_id = 1');
  assert.equal(row.revision, 2);
  assert.deepEqual(row.overrides, {});
});

// Verify that replay commits a mixed batch and concurrent duplicates reuse the recorded outcome.
test('replay commits a mixed batch and concurrent duplicates reuse the recorded outcome', { skip }, async t => {
  const db = await fixture(t);
  const { replayMutations } = await import('../src/sync/replayService.js');
  await db.query(`INSERT INTO APPOINTMENTS (appointment_id, patient_user_id, doctor_user_id, date_time, appointment_type, status)
    VALUES (1, 1, 2, NOW(), 'Medical', 'scheduled'), (2, 1, 2, NOW(), 'Medical', 'completed')`);
  const context = { user: { user_id: 2, roles: ['DOCTOR'] }, deviceId: 'fixture' };
  const appointment = { client_mutation_id: 'fixture-appointment', table_name: 'APPOINTMENTS', action: 'UPDATE', payload: { appointment_id: 1, status: 'cancelled' } };
  const conflict = {
    client_mutation_id: 'fixture-conflict', table_name: 'EMR_RECORDS', action: 'CREATE',
    payload: { appointment_id: 2, patient_user_id: 1, chief_complaint: 'Fixture complaint', diagnosis: 'Fixture diagnosis' },
  };
  const invalid = { client_mutation_id: 'fixture-error', table_name: 'EMR_RECORDS', action: 'UPDATE', payload: {} };
  const [mixed, duplicate] = await Promise.all([
    replayMutations([appointment, conflict, invalid, null], context),
    replayMutations([appointment], context),
  ]);
  assert.deepEqual([mixed[0].status, duplicate[0].status].sort(), ['already_synced', 'synced']);
  assert.deepEqual(mixed.slice(1).map(/* Extract the results of the repeated and failing replay mutations. */ row => row.status), ['conflict', 'error', 'error']);
  assert.deepEqual(await replayMutations([conflict, invalid], context), mixed.slice(1, 3));
  const [[row]] = await db.query('SELECT status, version FROM APPOINTMENTS WHERE appointment_id = 1');
  assert.deepEqual(row, { status: 'cancelled', version: 2 });
  const [saved] = await db.query('SELECT sync_status FROM LOCAL_SYNC_LOGS ORDER BY sync_id');
  assert.deepEqual(saved.map(/* Inspect the persisted replay statuses for deduplication and failure handling. */ entry => entry.sync_status).sort(), ['conflict', 'error', 'synced']);
  const { request } = await mountedApi(t);
  const owned = await request('/sync/legacy-ownership', { method: 'POST', json: { appointmentIds: [1, 2, 3] } });
  assert.deepEqual(await owned.json(), { appointmentIds: [1, 2] });
  const other = await request('/sync/legacy-ownership', { userId: 6, roles: ['DENTIST'], method: 'POST', json: { appointmentIds: [1, 2] } });
  assert.deepEqual(await other.json(), { appointmentIds: [] });
  const denied = await replayMutations([{
    ...appointment, client_mutation_id: 'different-account', payload: { appointment_id: 2, status: 'completed' },
  }], { user: { user_id: 7, roles: ['DENTIST'] }, deviceId: 'fixture' });
  assert.equal(denied[0].status, 'error');
});

// Verify that both status endpoints release a single-connection pool before concurrent queue notifications.
test('both status endpoints release a single-connection pool before concurrent queue notifications', { skip }, async t => {
  const db = await fixture(t, 1);
  await insertCheckedInAppointments(db);
  const { request, emit } = await mountedApi(t);
  const results = await Promise.all([
    request('/appointments/1/status', { method: 'PATCH', json: { status: 'serving' } }),
    request('/appointments/queue/2/status', { userId: 3, roles: ['NURSE'], method: 'PATCH', json: { status: 'in-consultation' } }),
  ]);
  for (const response of results) assert.equal(response.status, 200, await response.text());
  const [appointments] = await db.query('SELECT status FROM APPOINTMENTS ORDER BY appointment_id');
  const [tickets] = await db.query('SELECT status FROM QUEUE ORDER BY queue_id');
  assert.deepEqual(appointments.map(/* Extract appointment statuses after the concurrent queue transitions. */ row => row.status), ['serving', 'serving']);
  assert.deepEqual(tickets.map(/* Extract ticket statuses after the concurrent queue transitions. */ row => row.status), ['in-consultation', 'in-consultation']);
  assert.equal(emit.mock.calls.filter(/* Select the emitted appointment status events. */ call => call.arguments[0] === 'appointment:status_changed').length, 2);
  const invalid = await request('/appointments/1/status', { method: 'PATCH', json: { status: 'scheduled' } });
  assert.equal(invalid.status, 409);
  assert.equal((await invalid.json()).code, 'INVALID_TRANSITION');
});

// Verify that online completion and offline replay racing for the same appointment write one encounter.
test('online completion and offline replay racing for the same appointment write one encounter', { skip }, async t => {
  const db = await fixture(t);
  await insertCheckedInAppointments(db);
  const { request } = await mountedApi(t);
  const payload = { appointment_id: 1, patient_user_id: 5, chief_complaint: 'Fixture complaint', diagnosis: 'Fixture diagnosis' };
  const [online, replay] = await Promise.all([
    request('/appointments/1/complete', { method: 'POST', json: payload }),
    request('/sync/replay', { method: 'POST', json: { mutations: [
      { client_mutation_id: 'completion-race', table_name: 'EMR_RECORDS', action: 'CREATE', payload },
    ] } }),
  ]);
  const replayResult = (await replay.json()).results[0];
  assert.ok((online.status === 200 && replayResult.status === 'conflict') ||
    (online.status === 409 && replayResult.status === 'synced'));
  await online.json();
  const [[row]] = await db.query(`SELECT a.status, q.status AS ticket_status,
    (SELECT COUNT(*) FROM EMR_RECORDS WHERE appointment_id = a.appointment_id) AS records
    FROM APPOINTMENTS a JOIN QUEUE q USING (appointment_id) WHERE a.appointment_id = 1`);
  assert.deepEqual(row, { status: 'completed', ticket_status: 'done', records: 1 });

  await db.query("INSERT INTO USER_ROLES (user_id, role_id) SELECT 2, role_id FROM ROLES WHERE code = 'ADMIN'");
  const measurementsSaved = await request('/appointments/2/complete', { method: 'POST', roles: ['ADMIN'], json: {
    ...payload, patient_user_id: 7, vitals: { height: 170, weight: 65 },
  } });
  assert.equal(measurementsSaved.status, 200, await measurementsSaved.text());
  const [[measurements]] = await db.query('SELECT height, weight FROM HEALTH_PROFILES WHERE user_id = 7');
  assert.equal(Number(measurements.height), 170);
  assert.equal(Number(measurements.weight), 65);

  await db.query("INSERT INTO APPOINTMENTS (appointment_id, patient_user_id, doctor_user_id, date_time, appointment_type, status) VALUES (3, 8, 2, NOW(), 'Medical', 'checked_in')");
  await db.query('INSERT INTO QUEUE (patient_user_id, appointment_id, queue_date, queue_number) VALUES (8, 3, CURDATE(), 3)');
  await db.query(`CREATE TRIGGER reject_fixture_audit BEFORE INSERT ON AUDIT_LOGS
    FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture audit failure'`);
  const failed = await request('/appointments/3/complete', { method: 'POST', json: { ...payload, patient_user_id: 8 } });
  assert.equal(failed.status, 500, await failed.text());
  const [[rolledBack]] = await db.query(`SELECT a.status, q.status AS ticket_status,
    (SELECT COUNT(*) FROM EMR_RECORDS WHERE appointment_id = a.appointment_id) AS records
    FROM APPOINTMENTS a JOIN QUEUE q USING (appointment_id) WHERE a.appointment_id = 3`);
  assert.deepEqual(rolledBack, { status: 'checked_in', ticket_status: 'waiting', records: 0 });
});

// Verify that campus account creation saves optional health details and rolls back invalid profiles.
test('campus account creation saves optional health details and rolls back invalid profiles', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  // Submit an account creation request as the fixture administrator.
  const create = (role, fields, health_profile) => request('/admin/users', {
    roles: ['ADMIN'], userId: 1, method: 'POST', json: {
      first_name: 'Campus', last_name: 'Fixture', password: 'Z7!aQ3#rT9%w',
      role_code: role, email: role.toLowerCase() + '@creation.example.test', ...fields, health_profile,
    },
  });
  const profile = {
    sex: 'FEMALE', date_of_birth: '2004-02-29',
    emergency_contact_name: 'Fixture Contact', emergency_contact_phone: '+639000000000',
  };
  const invalid = await create('STUDENT', { student_no: 'ST-CREATE' }, { ...profile, date_of_birth: '2003-02-29' });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /valid date/);
  const [[remaining]] = await db.query("SELECT COUNT(*) AS total FROM USERS WHERE email = 'student@creation.example.test'");
  assert.equal(remaining.total, 0);

  for (const [role, fields] of [
    ['STUDENT', { student_no: 'ST-CREATE', course: 'Computing', year_level: 2 }],
    ['FACULTY', { faculty_no: 'FAC-CREATE', department: 'Computing', position: 'Instructor' }],
    ['NON_TEACHING', { employee_no: 'NT-CREATE', department: 'Facilities', position: 'Assistant' }],
  ]) {
    const response = await create(role, fields, profile);
    const result = await response.json();
    assert.equal(response.status, 201, result.error);
    const [[stored]] = await db.query(
      "SELECT sex, DATE_FORMAT(date_of_birth, '%Y-%m-%d') AS date_of_birth, emergency_contact_name, emergency_contact_phone FROM HEALTH_PROFILES WHERE user_id = ?",
      [result.userId],
    );
    assert.deepEqual({ ...stored }, profile);
  }
  const emptyResponse = await create('NON_TEACHING', { email: 'empty@creation.example.test' }, { sex: '', date_of_birth: null });
  const empty = await emptyResponse.json();
  assert.equal(emptyResponse.status, 201, empty.error);
  const [[emptyProfile]] = await db.query('SELECT COUNT(*) AS total FROM HEALTH_PROFILES WHERE user_id = ?', [empty.userId]);
  assert.equal(emptyProfile.total, 0);
});

test('Database Studio account import validates every role, rolls back the batch and hands off passwords once', { skip }, async t => {
  const db = await fixture(t);
  const { runMigrations } = await import('../src/db/migrate.js');
  await runMigrations(db);
  const { request } = await mountedApi(t);
  const superAdmin = { userId: 1, roles: ['ADMIN'] };
  const columns = ['first_name', 'last_name', 'email', 'role_code', 'student_no', 'course', 'faculty_no',
    'employee_no', 'license_no', 'admin_no', 'is_active', 'blood_type', 'height', 'weight', 'allergies',
    'chronic_conditions', 'sex', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone'];
  const csv = rows => [columns.join(','), ...rows.map(row => columns.map(
    field => '"' + String(row[field] ?? '').replaceAll('"', '""') + '"',
  ).join(','))].join('\r\n');
  const roster = (email, role_code, fields = {}) => ({
    first_name: 'CSV, Sample', last_name: 'Account', email: email + '@roster.example.test', role_code, ...fields,
  });
  const defaults = { role_code: 'STUDENT', is_active: 'suspended', course: 'Computing', year_level: '2', department: 'Campus services' };
  const call = (action, file, actor = superAdmin, confirmation = {}) => {
    const body = new FormData();
    body.set('csv', new Blob([file], { type: 'text/csv' }), 'roster.csv');
    body.set('defaults', JSON.stringify(defaults));
    for (const [key, value] of Object.entries(confirmation)) body.set(key, value);
    return request('/admin/db/account-import/' + action, { ...actor, method: 'POST', body });
  };
  const clean = csv([
    roster('student', '', {
      student_no: '0007', course: 'Nursing', is_active: 'active', blood_type: 'o+', height: '165.25', weight: '62.50',
      allergies: 'Fixture clinical allergy', chronic_conditions: 'Fixture chronic condition', sex: 'female',
      date_of_birth: '2004-02-29', emergency_contact_name: 'Fixture Contact', emergency_contact_phone: '09000000000',
    }),
    roster('faculty', 'FACULTY', { faculty_no: 'F-7', blood_type: 'AB-' }),
    roster('support', 'NON_TEACHING', { employee_no: 'E-7', weight: '70' }),
    roster('nurse', 'NURSE', { license_no: 'NR-7' }),
    roster('doctor', 'DOCTOR', { license_no: 'DR-7' }),
    roster('dentist', 'DENTIST', { license_no: 'DT-7' }),
    roster('responder', 'EMERGENCY_RESPONDER'),
    roster('admin', 'admin', { admin_no: 'A-7', is_active: 'active' }),
  ]);

  const limited = await request('/admin/users', { ...superAdmin, method: 'POST', json: {
    first_name: 'Limited', last_name: 'Fixture', email: 'limited@import-test.example.test',
    password: 's7#y7M4cj9!gDPMZ', role_code: 'ADMIN', admin_permissions: ['DATABASE_MANAGE'],
  } });
  assert.equal(limited.status, 201);
  const limitedActor = { roles: ['ADMIN'], userId: (await limited.json()).userId };
  const missingGrant = await call('preview', clean, limitedActor);
  assert.equal(missingGrant.status, 403);
  assert.equal((await missingGrant.json()).requiredPermission, 'USERS_MANAGE');
  const grant = await request('/admin/users/' + limitedActor.userId + '/permissions', {
    ...superAdmin, method: 'PUT', json: { admin_permissions: ['DATABASE_MANAGE', 'USERS_MANAGE'] },
  });
  assert.equal(grant.status, 200);
  assert.equal((await call('preview', clean, limitedActor)).status, 403);
  assert.equal((await call('preview', csv([roster('allowed', 'NON_TEACHING')]), limitedActor)).status, 200);

  const [[archived]] = await db.query('SELECT email FROM USERS WHERE user_id = 5');
  await db.query('UPDATE USERS SET deleted_at = NOW() WHERE user_id = 5');
  const invalid = csv([
    { ...roster('archived', 'NON_TEACHING'), email: archived.email },
    roster('duplicate', 'NON_TEACHING'), roster('DUPLICATE', 'NON_TEACHING'), roster('unlicensed', 'NURSE'),
    roster('invalid-blood', 'STUDENT', { student_no: 'ST-INVALID', blood_type: 'Z+' }),
    roster('invalid-metric', 'FACULTY', { faculty_no: 'FC-INVALID', height: '450' }),
    roster('staff-health', 'NURSE', { license_no: 'L-EXTRA', weight: '70' }),
  ]);
  const invalidPreview = await (await call('preview', invalid)).json();
  assert.equal(invalidPreview.batchId, undefined);
  assert.deepEqual(invalidPreview.rows.map(row => row.line), [2, 3, 4, 5, 6, 7, 8]);
  assert.match(invalidPreview.rows[0].errors.join(' '), /existing or archived/);
  assert.match(invalidPreview.rows[1].errors.join(' '), /more than once/);
  assert.match(invalidPreview.rows[2].errors.join(' '), /more than once/);
  assert.match(invalidPreview.rows[3].errors.join(' '), /license number/);
  assert.match(invalidPreview.rows[4].errors.join(' '), /invalid blood type/i);
  assert.match(invalidPreview.rows[5].errors.join(' '), /height \(cm\)/);
  assert.match(invalidPreview.rows[6].errors.join(' '), /weight does not apply/);
  assert.ok(invalidPreview.rows.slice(4).every(row => row.account?.healthProfile === undefined));

  const previewResponse = await call('preview', '\ufeff' + clean);
  const preview = await previewResponse.json();
  assert.equal(previewResponse.status, 200, preview.error);
  assert.equal(previewResponse.headers.get('cache-control'), 'no-store');
  assert.ok(preview.batchId);
  assert.deepEqual(preview.rows[0].account.profile, { student_no: '0007', course: 'Nursing', year_level: 2 });
  assert.equal(preview.rows[1].account.profile.department, 'Campus services');
  assert.equal(preview.rows[1].account.active, false);
  assert.equal(preview.rows[7].account.active, true);
  assert.deepEqual(preview.rows.map(row => row.account.hasHealthProfile), [true, true, true, false, false, false, false, false]);
  assert.deepEqual(preview.rows.map(row => row.account.healthProfile), [
    {
      blood_type: 'O+', height: 165.25, weight: 62.5, allergies: 'Fixture clinical allergy',
      chronic_conditions: 'Fixture chronic condition', sex: 'FEMALE', date_of_birth: '2004-02-29',
      emergency_contact_name: 'Fixture Contact', emergency_contact_phone: '09000000000',
    },
    { blood_type: 'AB-' }, { weight: 70 }, undefined, undefined, undefined, undefined, undefined,
  ]);
  const confirmation = { batchId: preview.batchId, previewToken: preview.previewToken };
  assert.equal((await call('commit', clean, superAdmin, confirmation)).status, 409);

  await db.query(`CREATE TRIGGER reject_import_audit BEFORE INSERT ON AUDIT_LOGS
    FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture import audit failure'`);
  const commit = () => call('commit', '\ufeff' + clean, superAdmin, confirmation);
  assert.equal((await commit()).status, 500);
  const [[rolledBack]] = await db.query(`SELECT
    (SELECT COUNT(*) FROM USERS WHERE email LIKE '%@roster.example.test') AS accounts,
    (SELECT COUNT(*) FROM ACCOUNT_IMPORT_BATCHES) AS batches`);
  assert.deepEqual(rolledBack, { accounts: 0, batches: 0 });
  await db.query('DROP TRIGGER reject_import_audit');

  const outcomes = await Promise.all([commit(), commit()]);
  assert.deepEqual(outcomes.map(response => response.status).sort(), [200, 201]);
  const creationResponse = outcomes.find(response => response.status === 201);
  assert.equal(creationResponse.headers.get('cache-control'), 'no-store');
  const created = await creationResponse.json();
  const replay = await outcomes.find(response => response.status === 200).json();
  assert.deepEqual(replay, { count: 8, replayed: true });
  assert.equal(created.count, 8);
  assert.equal(new Set(created.credentials.map(row => row.password)).size, 8);
  const [users] = await db.query(`SELECT u.user_id, u.email, u.password_hash, u.is_active, r.code,
    (SELECT COUNT(*) FROM USER_ADMIN_PERMISSIONS g WHERE g.user_id = u.user_id) AS grants
    FROM USERS u JOIN USER_ROLES ur USING (user_id) JOIN ROLES r USING (role_id)
    WHERE email LIKE '%@roster.example.test' ORDER BY u.user_id`);
  assert.deepEqual(users.map(user => user.code), ['STUDENT', 'FACULTY', 'NON_TEACHING', 'NURSE', 'DOCTOR', 'DENTIST', 'EMERGENCY_RESPONDER', 'ADMIN']);
  assert.deepEqual(users.map(user => user.is_active), [1, 0, 0, 0, 0, 0, 0, 1]);
  assert.equal(users[7].grants, 0);
  const [healthProfiles] = await db.query(`SELECT h.user_id, h.blood_type, h.height, h.weight, h.allergies,
    h.chronic_conditions, h.sex, DATE_FORMAT(h.date_of_birth, '%Y-%m-%d') AS date_of_birth,
    h.emergency_contact_name, h.emergency_contact_phone
    FROM HEALTH_PROFILES h JOIN USERS u USING (user_id)
    WHERE u.email LIKE '%@roster.example.test' ORDER BY h.user_id`);
  assert.deepEqual(healthProfiles.map(profile => profile.user_id), users.slice(0, 3).map(user => user.user_id));
  const [studentHealth, facultyHealth, supportHealth] = healthProfiles;
  assert.equal(studentHealth.blood_type, 'O+');
  assert.equal(Number(studentHealth.height), 165.25);
  assert.equal(Number(studentHealth.weight), 62.5);
  assert.equal(studentHealth.sex, 'FEMALE');
  assert.equal(studentHealth.date_of_birth, '2004-02-29');
  assert.equal(studentHealth.emergency_contact_name, 'Fixture Contact');
  assert.equal(studentHealth.emergency_contact_phone, '09000000000');
  assert.equal(facultyHealth.blood_type, 'AB-');
  assert.equal(Number(supportHealth.weight), 70);
  const { decrypt } = await import('../src/utils/cryptoVault.js');
  assert.match(studentHealth.allergies, /^enc:v2:/);
  assert.match(studentHealth.chronic_conditions, /^enc:v2:/);
  assert.equal(decrypt(studentHealth.allergies), 'Fixture clinical allergy');
  assert.equal(decrypt(studentHealth.chronic_conditions), 'Fixture chronic condition');
  for (const { email, password } of created.credentials) {
    const user = users.find(user => user.email === email);
    assert.equal(email === password, ['STUDENT', 'FACULTY', 'NON_TEACHING'].includes(user.code));
    assert.equal(await bcrypt.compare(password, user.password_hash), true);
  }
  const adminCredentials = created.credentials.find(({ email }) => email === users[7].email);
  const login = await request('/auth/login', { method: 'POST', json: adminCredentials });
  assert.equal(login.status, 200);
  const [entries] = await db.query("SELECT new_value FROM AUDIT_LOGS WHERE JSON_UNQUOTE(JSON_EXTRACT(new_value, '$.batch_id')) = ?", [preview.batchId]);
  assert.equal(entries.length, 11);
  assert.match(JSON.stringify(entries), /ADMIN_IMPORT_HEALTH_PROFILE/);
  assert.doesNotMatch(JSON.stringify(entries), /Fixture clinical allergy|Fixture chronic condition|2004-02-29|165\.25/);
  assert.ok(created.credentials.every(({ password }) => !JSON.stringify(entries).includes(password)));
  const assign = await request('/admin/users/' + users[7].user_id + '/permissions', {
    ...superAdmin, method: 'PUT', json: { admin_permissions: ['USERS_MANAGE'] },
  });
  assert.equal(assign.status, 200);

  const historyPath = '/admin/db/account-import/batches';
  const listed = await request(historyPath, superAdmin);
  const [{ importerId, fileName, count, undoneAt }] = (await listed.json()).batches;
  assert.deepEqual({ importerId, fileName, count, undoneAt }, { importerId: '1', fileName: 'roster.csv', count: 8, undoneAt: null });
  const undoPath = `${historyPath}/${importerId}/${preview.batchId}/undo`;
  const undo = actor => request(undoPath, { ...actor, method: 'POST' });
  assert.equal((await undo(limitedActor)).status, 404);
  assert.deepEqual((await (await request(historyPath, limitedActor)).json()).batches, []);

  await db.query(`CREATE TRIGGER reject_undo_audit BEFORE INSERT ON AUDIT_LOGS
    FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture undo audit failure'`);
  assert.equal((await undo(superAdmin)).status, 500);
  const [[beforeUndo]] = await db.query('SELECT undone_at FROM ACCOUNT_IMPORT_BATCHES WHERE batch_id = ?', [preview.batchId]);
  assert.equal(beforeUndo.undone_at, null);
  const [[unarchived]] = await db.query('SELECT COUNT(*) AS total FROM USERS WHERE user_id IN (?) AND deleted_at IS NULL',
    [users.map(user => user.user_id)]);
  assert.equal(unarchived.total, 8);
  await db.query('DROP TRIGGER reject_undo_audit');

  const undoResponses = await Promise.all([undo(superAdmin), undo(superAdmin)]);
  assert.ok(undoResponses.every(response => response.status === 200));
  const undoResults = await Promise.all(undoResponses.map(response => response.json()));
  assert.deepEqual(undoResults.map(result => result.replayed).sort(), [false, true]);
  const [[archivedCount]] = await db.query('SELECT COUNT(*) AS total FROM USERS WHERE user_id IN (?) AND deleted_at IS NOT NULL AND is_active = 0',
    [users.map(user => user.user_id)]);
  assert.equal(archivedCount.total, 8);
  assert.equal((await request('/auth/login', { method: 'POST', json: adminCredentials })).status, 403);
  const [[retained]] = await db.query('SELECT COUNT(*) AS total FROM HEALTH_PROFILES WHERE user_id IN (?)', [users.map(user => user.user_id)]);
  assert.equal(retained.total, 3);
  assert.equal((await commit()).status, 409);
});

test('Database Studio previews large CSV files and commits more than 100 accounts together', { skip }, async t => {
  const db = await fixture(t);
  const { runMigrations } = await import('../src/db/migrate.js');
  await runMigrations(db);
  const { request } = await mountedApi(t);
  const call = (action, rows, confirmation = {}) => {
    const file = ['first_name,last_name,email,role_code', ...rows].join('\r\n');
    const body = new FormData();
    body.set('csv', new Blob([file], { type: 'text/csv' }), 'large-roster.csv');
    for (const [key, value] of Object.entries(confirmation)) body.set(key, value);
    return request('/admin/db/account-import/' + action, { userId: 1, roles: ['ADMIN'], method: 'POST', body, timeout: 60_000 });
  };
  const makeRow = email => `${'First'.padEnd(98, 'a')},${'Last'.padEnd(98, 'b')},${email},NON_TEACHING`;
  const duplicateFile = [
    makeRow('straße@large-import.example.test'),
    ...Array.from({ length: 1100 }, (_, i) => makeRow(`sample-${i}@large-import.example.test`)),
    makeRow('STRASSE@large-import.example.test'),
  ];
  assert.ok(Buffer.byteLength(duplicateFile.join('\r\n')) > 256 * 1024);
  const duplicate = await call('preview', duplicateFile);
  assert.equal(duplicate.status, 200);
  const flagged = await duplicate.json();
  assert.equal(flagged.rows.length, duplicateFile.length);
  assert.equal(flagged.previewToken, undefined);
  assert.deepEqual(flagged.rows.filter(row => row.errors.length).map(row => row.line), [2, duplicateFile.length + 1]);
  assert.ok(flagged.rows[0].errors[0].includes('more than once'));

  const cleanFile = duplicateFile.slice(1, 102);
  const preview = await (await call('preview', cleanFile)).json();
  assert.ok(preview.previewToken);
  const confirmation = { batchId: preview.batchId, previewToken: preview.previewToken };
  const response = await call('commit', cleanFile, confirmation);
  const created = await response.json();
  assert.equal(response.status, 201, created.error);
  assert.equal(created.count, 101);
  assert.equal(created.credentials.length, 101);
  const replay = await (await call('commit', cleanFile, confirmation)).json();
  assert.deepEqual(replay, { count: 101, replayed: true });
  const [[receipt]] = await db.query('SELECT account_count FROM ACCOUNT_IMPORT_BATCHES WHERE batch_id = ?', [preview.batchId]);
  assert.equal(receipt.account_count, 101);
});

// Verify that Terminal grants can be assigned at account creation and revoked during the same session.
test('Terminal grants can be assigned at account creation and revoked during the same session', { skip }, async t => {
  await fixture(t);
  const { request } = await mountedApi(t);
  const superAdmin = { roles: ['ADMIN'], userId: 1 };
  const response = await request('/admin/users', {
    ...superAdmin, method: 'POST', json: {
      first_name: 'Terminal', last_name: 'Reviewer', email: 'terminal@creation.example.test',
      password: 'Z7!aQ3#rT9%w', role_code: 'ADMIN', admin_permissions: ['TERMINAL_VIEW'],
    },
  });
  const account = await response.json();
  assert.equal(response.status, 201, account.error);
  const reviewer = { token: jwt.sign({ session_version: 1, jti: crypto.randomUUID(), purpose: 'HEALTHLINK_SESSION', auth_method: 'desktop_password', user_id: account.userId, roles: ['ADMIN'] }, process.env.JWT_SECRET, { expiresIn: '5m' }) };
  const path = '/admin/operations';
  assert.equal((await request(path, reviewer)).status, 200);
  assert.equal((await request(path + '/restart', { ...reviewer, method: 'POST' })).status, 403);
  const revoke = await request(`/admin/users/${account.userId}/permissions`, {
    ...superAdmin, method: 'PUT', json: { admin_permissions: ['TELEMETRY_VIEW'] },
  });
  assert.equal(revoke.status, 200);
  assert.equal((await request(path, reviewer)).status, 403);
});

// Verify that both account update routes recognize mixed-role admins and failed profile edits roll back
// grants.
test('both account update routes recognize mixed-role admins and failed profile edits roll back grants', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  await db.query('INSERT INTO USER_ROLES (user_id, role_id) VALUES (1, 1), (8, 7)');
  await db.query(`INSERT INTO USER_ADMIN_PERMISSIONS (user_id, permission_id)
    SELECT 8, permission_id FROM ADMIN_PERMISSIONS WHERE code = 'USERS_MANAGE'`);
  const limited = { userId: 8, roles: ['ADMIN'] };
  const superAdmin = { userId: 1, roles: ['ADMIN'] };

  const denyRole = await request('/admin/users/1/role', { ...limited, method: 'PATCH', json: { role_code: 'STUDENT' } });
  const denyProfile = await request('/admin/users/1', { ...limited, method: 'PUT', json: {
    first_name: 'Fixture', last_name: 'Admin', email: 'fixture-admin@example.test',
  } });
  assert.equal(denyRole.status, 403);
  assert.equal(denyProfile.status, 403);

  const missingLicense = await request('/admin/users/7/role', { ...superAdmin, method: 'PATCH', json: { role_code: 'DENTIST' } });
  assert.equal(missingLicense.status, 400);
  assert.match((await missingLicense.json()).error, /PRC license/);

  const profile = { first_name: 'Fixture', last_name: 'Dentist', email: 'fixture-dentist@example.test', role_code: 'DENTIST', license_no: 'FIXTURE-PRC' };
  const invalid = await request('/admin/users/8', { ...superAdmin, method: 'PUT', json: { ...profile, health_profile: null } });
  assert.equal(invalid.status, 400, await invalid.text());
  const [[before]] = await db.query(`SELECT first_name,
    (SELECT COUNT(*) FROM USER_ADMIN_PERMISSIONS WHERE user_id = 8) AS grants,
    (SELECT COUNT(*) FROM NON_TEACHING_PROFILES WHERE user_id = 8) AS old_profiles
    FROM USERS WHERE user_id = 8`);
  assert.deepEqual(before, { first_name: 'Ernesto', grants: 1, old_profiles: 1 });

  const saved = await request('/admin/users/8', { ...superAdmin, method: 'PUT', json: profile });
  assert.equal(saved.status, 200, await saved.text());
  const [[after]] = await db.query(`SELECT first_name,
    (SELECT COUNT(*) FROM USER_ADMIN_PERMISSIONS WHERE user_id = 8) AS grants,
    (SELECT COUNT(*) FROM NON_TEACHING_PROFILES WHERE user_id = 8) AS old_profiles
    FROM USERS WHERE user_id = 8`);
  assert.deepEqual(after, { first_name: 'Fixture', grants: 0, old_profiles: 0 });
});

// Verify that queue reads pick the latest live prescription and keep the clinic-day boundaries.
test('queue reads pick the latest live prescription and keep the clinic-day boundaries', { skip }, async t => {
  const db = await fixture(t);
  await db.query(`INSERT INTO APPOINTMENTS (appointment_id, patient_user_id, doctor_user_id, date_time, appointment_type, status)
    VALUES (1, 5, 2, CURDATE(), 'Medical', 'completed'),
           (2, 5, 2, CURDATE() - INTERVAL 1 DAY, 'Medical', 'scheduled'),
           (3, 5, 2, CURDATE() + INTERVAL 1 DAY, 'Medical', 'scheduled'),
           (4, 5, 2, CURDATE(), 'Medical', 'no_show'),
           (5, 5, 2, CURDATE() + INTERVAL 1 DAY - INTERVAL 1 SECOND, 'Medical', 'no_show'),
           (6, 5, 2, CURDATE() + INTERVAL 1 DAY, 'Medical', 'no_show')`);
  await db.query(`INSERT INTO EMR_RECORDS (emr_id, patient_user_id, doctor_user_id, appointment_id, chief_complaint, diagnosis)
    VALUES (1, 5, 2, 1, 'fixture complaint', 'fixture diagnosis')`);
  await db.query(`INSERT INTO PRESCRIPTIONS
    (prescription_id, emr_id, patient_user_id, doctor_user_id, issued_at, expires_at, qr_token, notes, deleted_at)
    VALUES (1, 1, 5, 2, NOW(), CURDATE(), 'roster-1', 'older', NULL),
           (2, 1, 5, 2, NOW(), CURDATE(), 'roster-2', 'latest', NULL),
           (3, 1, 5, 2, NOW(), CURDATE(), 'roster-3', 'deleted', NOW())`);
  const { request } = await mountedApi(t);
  const roster = await (await request('/appointments/today?filter=history')).json();
  // Select the target appointment to check that joined records do not duplicate it.
  const completed = roster.filter(row => row.appointment_id === 1);
  assert.equal(completed.length, 1);
  assert.equal(completed[0].past_dietary_notes, 'latest');
  const arrivals = await (await request('/appointments/expected-today')).json();
  assert.deepEqual(arrivals.map(/* Extract arrival IDs for the clinic-day boundary check. */ row => row.appointment_id), [2]);
  assert.deepEqual(await (await request('/appointments/no-shows-today')).json(), { count: 2 });

  // Build old no-show fixtures outside the clinic day.
  const older = Array.from({ length: 1000 }, () => [5, 2, '2025-01-01 10:00:00', 'Medical', 'no_show']);
  await db.query('INSERT INTO APPOINTMENTS (patient_user_id, doctor_user_id, date_time, appointment_type, status) VALUES ?', [older]);
  const select = "EXPLAIN SELECT COUNT(*) FROM APPOINTMENTS WHERE status = 'no_show' AND deleted_at IS NULL AND ";
  const [[before]] = await db.query(select.replace('FROM APPOINTMENTS', 'FROM APPOINTMENTS IGNORE INDEX (idx_app_status_datetime)') +
    'DATE(date_time) = CURDATE()');
  const [[after]] = await db.query(select + 'date_time >= CURDATE() AND date_time < CURDATE() + INTERVAL 1 DAY');
  assert.equal(after.key, 'idx_app_status_datetime');
  assert.equal(after.type, 'range');
  t.diagnostic(`No-show query plan: ${before.type} (${before.key ?? 'no index'}) to ${after.type} (${after.key})`);
});

test('demotion, credential resets and logout revoke the affected sessions in MySQL', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const superAdmin = { userId: 1, roles: ['ADMIN'] };
  await db.query("INSERT INTO USER_ROLES (user_id,role_id) SELECT 5,role_id FROM ROLES WHERE code='ADMIN'");
  await db.query("INSERT INTO USER_ADMIN_PERMISSIONS (user_id,permission_id) SELECT 5,permission_id FROM ADMIN_PERMISSIONS WHERE code='TERMINAL_VIEW'");
  const session = (roles, version) => jwt.sign({
    purpose: 'HEALTHLINK_SESSION', auth_method: 'desktop_password', jti: randomUUID(),
    user_id: 5, session_version: version, roles,
  }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const admin = { token: session(['STUDENT', 'ADMIN'], 1) };
  for (const path of ['/sync/bootstrap', '/sync/bootstrap?paging=1']) {
    assert.equal((await request(path, admin)).status, 403);
  }
  const demote = await request('/admin/users/5/role', { ...superAdmin, method: 'PATCH', json: { role_code: 'STUDENT' } });
  assert.equal(demote.status, 200, await demote.text());
  assert.equal((await request('/admin/permissions', admin)).status, 401);
  const first = { token: session(['STUDENT'], 2) };
  const second = { token: session(['STUDENT'], 2) };
  assert.equal((await request('/auth/logout', { ...first, method: 'POST', json: {} })).status, 200);
  assert.equal((await request('/profile/theme', first)).status, 401);
  assert.equal((await request('/profile/theme', second)).status, 200);
  const reset = await request('/admin/users/5/reset-password', { ...superAdmin, method: 'POST', json: { newPassword: 'Long!Replacement592' } });
  assert.equal(reset.status, 200, await reset.text());
  assert.equal((await request('/profile/theme', second)).status, 401);
  const recovered = { token: session(['STUDENT'], 3) };
  const another = { token: session(['STUDENT'], 3) };
  const change = await request('/auth/change-password', { ...recovered, method: 'PUT', json: {
    currentPassword: 'Long!Replacement592', newPassword: 'Updated!Credential457',
  } });
  assert.equal(change.status, 200, await change.text());
  for (const prior of [recovered, another]) assert.equal((await request('/profile/theme', prior)).status, 401);
});

// Verify that paged offline bootstrap drains both streams and defers changes at the watermark.
test('paged offline bootstrap drains both streams and defers changes at the watermark', { skip }, async t => {
  const db = await fixture(t);
  // Build distinct patient fixture rows for bootstrap pagination.
  const extraPatients = Array.from({ length: 503 }, (_, index) => [`fixture-${index}@example.test`, 'fixture', 'Sync', 'Patient']);
  await db.query('INSERT INTO USERS (email, password_hash, first_name, last_name) VALUES ?', [extraPatients]);
  // Build encounter fixture rows for bootstrap pagination and watermark checks.
  const [assigned] = await db.query("SELECT user_id FROM USERS WHERE email LIKE 'fixture-%@example.test' ORDER BY user_id");
  const encounters = assigned.map(row => [row.user_id, 2, 'fixture complaint', 'fixture diagnosis']);
  await db.query('INSERT INTO EMR_RECORDS (patient_user_id, doctor_user_id, chief_complaint, diagnosis) VALUES ?', [encounters]);
  await db.query('UPDATE EMR_RECORDS SET updated_at = NOW() - INTERVAL 1 MINUTE');

  const { request } = await mountedApi(t);
  const first = await (await request('/sync/bootstrap?paging=1')).json();
  assert.equal(first.patients.length, 500);
  assert.equal(first.emrRecords.length, 500);
  assert.ok(first.patients.every(patient => assigned.some(row => row.user_id === patient.user_id)));
  const [[audit]] = await db.query("SELECT COUNT(*) AS total FROM PHI_ACCESS_LOGS WHERE user_id = 2 AND patient_user_id IS NOT NULL AND purpose = 'Clinical offline sync'");
  assert.equal(audit.total, 1000);
  const nurse = await (await request('/sync/bootstrap', { userId: 3, roles: ['NURSE'] })).json();
  assert.deepEqual(nurse.emrRecords, []);
  assert.ok(first.nextCursor);
  const pagePath = '/sync/bootstrap?paging=1&cursor=' + encodeURIComponent(first.nextCursor);
  const forbidden = await request(pagePath, { userId: 3, roles: ['NURSE'] });
  assert.equal(forbidden.status, 400);
  await forbidden.json();

  const upperTime = Math.floor(Date.parse(first.serverTime) / 1000);
  await db.query('UPDATE EMR_RECORDS SET updated_at = FROM_UNIXTIME(?) WHERE emr_id = 503', [upperTime]);
  const second = await (await request(pagePath)).json();
  assert.equal(second.serverTime, first.serverTime);
  assert.equal(second.nextCursor, null);
  assert.deepEqual(second.emrRecords.map(/* Extract IDs from the second encounter page. */ record => record.emr_id), [501, 502]);
  assert.equal(new Set([...first.patients, ...second.patients].map(/* Combine IDs from both patient pages for completeness and duplicate checks. */ patient => patient.user_id)).size, assigned.length);

  const [[clock]] = await db.query('SELECT UNIX_TIMESTAMP() AS now');
  if (clock.now <= upperTime) await setTimeout(1_050);
  const delta = await (await request('/sync/bootstrap?paging=1&checkpoint=' + encodeURIComponent(first.serverTime))).json();
  assert.deepEqual(delta.emrRecords.map(/* Extract the encounter IDs returned after the previous watermark. */ record => record.emr_id), [503]);
  const legacy = await (await request('/sync/bootstrap')).json();
  assert.equal(legacy.emrRecords.length, 500);
  assert.equal(Object.hasOwn(legacy, 'nextCursor'), false);
});

// Verify that analytics timelines share the database calendar and empty summaries report real values.
test('analytics timelines share the database calendar and empty summaries report real values', { skip }, async t => {
  const db = await fixture(t, 1);
  const [[clock]] = await db.query("SELECT UNIX_TIMESTAMP('2026-11-13 00:00:01') AS epoch");
  await db.query('SET timestamp = ?', [clock.epoch]);
  const { request } = await mountedApi(t);
  const empty = await (await request('/analytics/summary')).json();
  assert.deepEqual(empty.operations.deptBreakdown, []);
  assert.deepEqual(empty.clinical.topDiagnoses, []);
  assert.equal(empty.operations.emergencyMetrics.timedClosures, 0);
  await db.query(`INSERT INTO EMR_RECORDS
    (patient_user_id, doctor_user_id, chief_complaint, diagnosis, encounter_date, deleted_at)
    VALUES (5, 2, '', '', '2026-11-12 23:59:59', NULL),
           (5, 2, '', '', '2026-11-13 00:00:00', NULL),
           (5, 2, '', '', '2026-11-13 00:00:01', NOW()),
           (5, 2, '', '', '2026-11-14 00:00:00', NULL)`);
  await db.query(`INSERT INTO EMERGENCY_ALERTS (user_id, location, created_at, status)
    VALUES (5, ST_GeomFromText('POINT(0 0)', 4326), '2026-11-13 00:00:00', 'triggered')`);
  const result = await request('/analytics/summary');
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.operations.emergencyMetrics.timedClosures, 0);
  assert.equal(data.operations.timeSeries.length, 14);
  assert.deepEqual(data.operations.timeSeries.map(/* Read dates from the encounter timeline for calendar alignment checks. */ day => day.date), data.operations.emergencyTimeSeries.map(/* Read dates from the SOS timeline for calendar alignment checks. */ day => day.date));
  assert.deepEqual(data.operations.timeSeries.slice(-2).map(/* Select encounter count and partial-day fields for the two latest dates. */ ({ date, count, partial }) => [date, count, partial]),
    [['2026-11-12', 1, false], ['2026-11-13', 1, true]]);
  assert.deepEqual(data.operations.emergencyTimeSeries.slice(-2).map(/* Select the two newest SOS counts for comparison. */ day => day.count), [0, 1]);
  await db.query("UPDATE EMERGENCY_ALERTS SET status = 'resolved', response_time_seconds = 0");
  const updated = await (await request('/analytics/summary')).json();
  assert.equal(updated.operations.emergencyMetrics.timedClosures, 1);
  assert.equal(Number(updated.operations.emergencyMetrics.avgResponseSeconds), 0);
});

// Verify that analytics exports and dashboard use the shared department totals.
test('analytics exports and dashboard use the shared department totals', { skip }, async t => {
  const db = await fixture(t);
  await db.query(`INSERT INTO APPOINTMENTS (patient_user_id, doctor_user_id, date_time, appointment_type, status)
    VALUES (5, 2, NOW(), 'Medical', 'completed'), (5, 2, NOW(), 'Medical', 'completed'),
           (5, 2, NOW(), 'Medical', 'cancelled'), (7, 2, NOW(), 'Medical', 'completed')`);
  const { request } = await mountedApi(t);
  const departments = await (await request('/analytics/by-department')).json();
  assert.deepEqual(departments, [
    { department: 'BS Information Technology', consultation_count: 2, consultations_count: 2 },
    { department: 'College of Computing Studies', consultation_count: 1, consultations_count: 1 },
  ]);
  const csv = await request('/analytics/export/csv');
  assert.equal(csv.status, 200);
  assert.match(await csv.text(), /"BS Information Technology",2/);

  const excel = await request('/analytics/export/excel');
  assert.equal(excel.status, 200);
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await excel.arrayBuffer());
  assert.deepEqual(workbook.worksheets.map(/* Extract report worksheet names to find the department section. */ sheet => sheet.name), [
    'Clinical Diagnoses', 'Department Volume', 'Respiratory Surveillance', 'Health-risk Groups', 'Formulary Dispensing',
  ]);
  assert.deepEqual(workbook.getWorksheet('Department Volume').getRow(2).values.slice(1), ['BS Information Technology', 2]);

  const pdf = await request('/analytics/export/pdf');
  assert.equal(pdf.status, 200);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
});

// Verify that new scoped analytics grants are effective and revocable without a new session.
test('new scoped analytics grants are effective and revocable without a new session', { skip }, async t => {
  await fixture(t);
  const { request } = await mountedApi(t);
  const superAdmin = { roles: ['ADMIN'], userId: 1 };
  const response = await request('/admin/users', {
    ...superAdmin, method: 'POST', json: {
      first_name: 'Analytics', last_name: 'Reviewer', email: 'fixture-scoped-analytics@example.test',
      password: 'Z7!aQ3#rT9%w', role_code: 'ADMIN', admin_permissions: ['ANALYTICS_VIEW', 'ANALYTICS_CLINICAL'],
    },
  });
  const account = await response.json();
  assert.equal(response.status, 201, account.error);
  const reviewer = { token: jwt.sign({ session_version: 1, jti: crypto.randomUUID(), purpose: 'HEALTHLINK_SESSION', auth_method: 'desktop_password', user_id: account.userId, roles: ['ADMIN'] }, process.env.JWT_SECRET, { expiresIn: '5m' }) };
  const summary = await (await request('/analytics/summary', reviewer)).json();
  assert.deepEqual(summary.scopes, ['ANALYTICS_CLINICAL', 'ANALYTICS_SURVEILLANCE']);
  assert.ok(summary.clinical);
  assert.equal(summary.operations, null);
  assert.equal(summary.pharmacy, null);
  assert.equal(summary.headcount, null);
  assert.equal((await request('/analytics/by-department', reviewer)).status, 403);
  assert.equal((await request('/analytics/export/pdf', reviewer)).status, 403);

  const update = await request(`/admin/users/${account.userId}/permissions`, {
    ...superAdmin, method: 'PUT', json: { admin_permissions: ['ANALYTICS_VIEW', 'ANALYTICS_HEADCOUNT'] },
  });
  assert.equal(update.status, 200, await update.text());
  const revised = await (await request('/analytics/summary', reviewer)).json();
  assert.deepEqual(revised.scopes, ['ANALYTICS_HEADCOUNT']);
  assert.equal(revised.clinical, null);
  assert.ok(revised.headcount);

  const nurse = { roles: ['NURSE'], userId: 3 };
  const nurseSummary = await (await request('/analytics/summary', nurse)).json();
  assert.ok(nurseSummary.operations && nurseSummary.pharmacy);
  assert.equal(nurseSummary.clinical.topDiagnoses, null);
  assert.ok(nurseSummary.clinical.surveillance);
  assert.equal(nurseSummary.headcount, null);
  const csv = await request('/analytics/export/csv', nurse);
  assert.equal(csv.status, 200);
  assert.doesNotMatch(await csv.text(), /DIAGNOSES|HEADCOUNT/);

  const doctorToken = jwt.sign({ session_version: 1, jti: crypto.randomUUID(), purpose: 'HEALTHLINK_SESSION', auth_method: 'desktop_password', user_id: 2, roles: ['DOCTOR'] }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const roleUpdate = await request('/admin/users/2/role', { ...superAdmin, method: 'PATCH', json: { role_code: 'NURSE' } });
  assert.equal(roleUpdate.status, 200, await roleUpdate.text());
  assert.equal((await request('/analytics/summary', { token: doctorToken })).status, 401);
});

// Verify that Super Admins can customize, disable and reset staff analytics for existing sessions.
test('Super Admins can customize, disable and reset staff analytics for existing sessions', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const superAdmin = { userId: 1, roles: ['ADMIN'] };
  const nurseToken = jwt.sign({ session_version: 1, jti: crypto.randomUUID(), purpose: 'HEALTHLINK_SESSION', auth_method: 'desktop_password', user_id: 3, roles: ['NURSE'] }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const nurse = { token: nurseToken };
  const path = '/admin/users/3/analytics-permissions';
  // Save an analytics override as the fixture Super Admin.
  const write = (scopes, account = superAdmin) => request(path, { ...account, method: 'PUT', json: { scopes } });
  const original = await (await request(path, superAdmin)).json();
  assert.equal(original.override, null);
  assert.ok(original.defaults.includes('ANALYTICS_PHARMACY'));
  assert.ok(!original.defaults.includes('ANALYTICS_CLINICAL'));
  assert.equal((await request(path, nurse)).status, 403);
  await db.query(`INSERT INTO USER_ROLES (user_id, role_id) SELECT 4, role_id FROM ROLES WHERE code = 'ADMIN'`);
  await db.query(`INSERT INTO USER_ADMIN_PERMISSIONS (user_id, permission_id)
    SELECT 4, permission_id FROM ADMIN_PERMISSIONS WHERE code = 'USERS_MANAGE'`);
  assert.equal((await write([], { userId: 4, roles: ['ADMIN'] })).status, 403);
  assert.equal((await write(['SUPER_ADMIN'])).status, 400);
  const save = await write(['ANALYTICS_PHARMACY', 'ANALYTICS_EXPORT', 'ANALYTICS_CLINICAL']);
  assert.equal(save.status, 200, await save.text());
  const custom = await (await request('/analytics/summary', nurse)).json();
  assert.deepEqual(custom.clinical, { topDiagnoses: [], surveillance: null });
  assert.equal(custom.pharmacy.dispensing, null);
  assert.ok(custom.pharmacy.inventory);
  assert.equal(custom.operations, null);
  assert.equal((await request('/analytics/by-department', nurse)).status, 403);
  const csv = await request('/analytics/export/csv', nurse);
  assert.equal(csv.status, 200);
  const content = await csv.text();
  assert.match(content, /REORDER PRIORITIES/);
  assert.match(content, /TOP CLINICAL DIAGNOSES/);
  assert.doesNotMatch(content, /FORMULARY DISPENSING|RESPIRATORY SURVEILLANCE/);
  assert.equal((await write([])).status, 200);
  assert.deepEqual((await (await request(path, superAdmin)).json()).override, []);
  for (const suffix of ['summary', 'report-access', 'export/pdf']) {
    assert.equal((await request('/analytics/' + suffix, nurse)).status, 403);
  }
  assert.equal((await write(null)).status, 200);
  const reset = await (await request('/analytics/summary', nurse)).json();
  assert.deepEqual(reset.scopes, original.defaults);
  assert.ok(reset.clinical.surveillance);
  assert.equal(reset.clinical.topDiagnoses, null);
  const [[audit]] = await db.query("SELECT COUNT(*) AS total FROM AUDIT_LOGS WHERE table_affected = 'STAFF_ANALYTICS_PERMISSIONS'");
  assert.equal(audit.total, 3);
});

// Verify that reorder suggestions put the lowest usable stock ahead of prescription demand.
test('reorder suggestions put the lowest usable stock ahead of prescription demand', { skip }, async t => {
  const db = await fixture(t);
  await db.query(`INSERT INTO MEDICINES (medicine_id, name, generic_name, form, strength, unit, is_active)
    VALUES (1, 'Top demand', 'Fixture 1', 'Tablet', '10 mg', 'pcs', TRUE),
           (2, 'Expired only', 'Fixture 2', 'Tablet', '10 mg', 'pcs', TRUE),
           (3, 'Low stock', 'Fixture 3', 'Tablet', '10 mg', 'pcs', TRUE),
           (4, 'Low stock with demand', 'Fixture 4', 'Tablet', '10 mg', 'pcs', TRUE),
           (5, 'No batches', 'Fixture 5', 'Tablet', '10 mg', 'pcs', TRUE),
           (6, 'Second highest demand', 'Fixture 6', 'Tablet', '10 mg', 'pcs', TRUE),
           (7, 'Inactive', 'Fixture 7', 'Tablet', '10 mg', 'pcs', FALSE)`);
  await db.query(`INSERT INTO MEDICINE_BATCHES (medicine_id, batch_no, manufacture_date, expiry_date, quantity_on_hand, deleted_at)
    VALUES (1, 'a', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 100, NULL),
           (1, 'b', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 20, NULL),
           (2, 'c', CURDATE() - INTERVAL 1 YEAR, CURDATE() - INTERVAL 1 DAY, 200, NULL),
           (3, 'd', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 3, NULL),
           (4, 'e', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 3, NULL),
           (4, 'f', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 50, NOW()),
           (6, 'g', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 20, NULL)`);
  await db.query(`INSERT INTO EMR_RECORDS (emr_id, patient_user_id, doctor_user_id, chief_complaint, diagnosis)
    VALUES (1, 5, 2, 'fixture complaint', 'fixture diagnosis')`);
  await db.query(`INSERT INTO PRESCRIPTIONS
    (prescription_id, emr_id, patient_user_id, doctor_user_id, expires_at, qr_token, status)
    VALUES (1, 1, 5, 2, CURDATE(), 'reorder-active', 'active'),
           (2, 1, 5, 2, CURDATE(), 'reorder-cancelled', 'cancelled')`);
  await db.query(`INSERT INTO PRESCRIPTION_ITEMS (prescription_id, medicine_id, dosage, frequency, duration_days, quantity_prescribed)
    VALUES (1, 1, 'fixture', 'fixture', 1, 200), (1, 6, 'fixture', 'fixture', 1, 40),
           (1, 4, 'fixture', 'fixture', 1, 5), (2, 3, 'fixture', 'fixture', 1, 500)`);

  const { request } = await mountedApi(t);
  const summary = await request('/analytics/summary', { userId: 3, roles: ['NURSE'] });
  assert.equal(summary.status, 200);
  const { pharmacy } = await summary.json();
  assert.deepEqual(pharmacy.inventory.reorderPriorities.map(/* Extract medicine IDs from the ranked inventory recommendations. */ row => row.medicine_id), [2, 5, 4, 3]);
  assert.equal(pharmacy.dispensing.find(/* Find the second medicine fixture in the dispensing activity results. */ row => row.medicine_id === 2).availability, 'OUT_OF_STOCK');
  assert.equal(pharmacy.dispensing.find(/* Find the fifth medicine fixture in the dispensing activity results. */ row => row.medicine_id === 5).availability, 'OUT_OF_STOCK');
  assert.equal(pharmacy.dispensing.find(/* Find the first medicine fixture in the dispensing activity results. */ row => row.medicine_id === 1).availability, 'IN_STOCK');

  const response = await request('/inventory/reorder-suggestions', { userId: 3, roles: ['NURSE'] });
  assert.equal(response.status, 200);
  const suggestions = await response.json();
  assert.deepEqual(suggestions.map(/* Extract medicine IDs in the order returned by the reorder endpoint. */ row => row.medicine_id), [2, 5, 4, 3, 6, 1]);
  assert.deepEqual(suggestions.map(/* Compare numeric usable-stock totals in recommendation order. */ row => Number(row.total_stock_on_hand)), [0, 0, 3, 3, 20, 120]);
  assert.equal(suggestions[0].stock_status, 'OUT_OF_STOCK');
  assert.equal(Number(suggestions[2].suggested_reorder_qty), 27);
});

// Verify that pharmacy analytics separates recent dispensing, returns, intent and reorder priorities.
test('pharmacy analytics separates recent dispensing, returns, intent and reorder priorities', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const nurse = { userId: 3, roles: ['NURSE'] };
  await db.query(`INSERT INTO MEDICINES (medicine_id, name, generic_name, form, strength, unit, is_active)
    VALUES (1, 'Uncollected', 'Fixture 1', 'Tablet', '10 mg', 'pcs', TRUE),
           (2, 'Recently dispensed', 'Fixture 2', 'Tablet', '10 mg', 'pcs', TRUE),
           (3, 'Reversed', 'Fixture 3', 'Tablet', '10 mg', 'pcs', TRUE),
           (4, 'Historical demand', 'Fixture 4', 'Tablet', '10 mg', 'pcs', TRUE),
           (5, 'Never prescribed', 'Fixture 5', 'Tablet', '10 mg', 'pcs', TRUE),
           (6, 'Returned this window', 'Fixture 6', 'Tablet', '10 mg', 'pcs', TRUE),
           (7, 'Inactive', 'Fixture 7', 'Tablet', '10 mg', 'pcs', FALSE)`);
  const initial = await request('/analytics/summary', nurse);
  assert.equal(initial.status, 200);
  const initialPharmacy = (await initial.json()).pharmacy;
  assert.equal(initialPharmacy.dispensing.length, 6);
  assert.ok(initialPharmacy.dispensing.every(/* Check that no dispensing fixture has a net movement before ledger activity is added. */ row => Number(row.net_dispensed) === 0));
  assert.equal(initialPharmacy.inventory.reorderPriorities.length, 6);

  await db.query(`INSERT INTO MEDICINE_BATCHES (batch_id, medicine_id, batch_no, manufacture_date, expiry_date, quantity_on_hand)
    VALUES (1, 1, 'a', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 120),
           (2, 2, 'b', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 40),
           (3, 2, 'c', CURDATE() - INTERVAL 1 YEAR, CURDATE() - INTERVAL 1 DAY, 50),
           (4, 3, 'd', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 12),
           (5, 4, 'e', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 100),
           (6, 6, 'f', CURDATE() - INTERVAL 1 YEAR, CURDATE() + INTERVAL 1 MONTH, 25)`);
  await db.query(`INSERT INTO EMR_RECORDS (emr_id, patient_user_id, doctor_user_id, chief_complaint, diagnosis)
    VALUES (1, 5, 2, 'fixture complaint', 'fixture diagnosis')`);
  await db.query(`INSERT INTO PRESCRIPTIONS
    (prescription_id, emr_id, patient_user_id, doctor_user_id, issued_at, expires_at, qr_token, status)
    VALUES (1, 1, 5, 2, NOW(), CURDATE(), 'pharmacy-active', 'active'),
           (2, 1, 5, 2, NOW(), CURDATE(), 'pharmacy-cancelled', 'cancelled'),
           (3, 1, 5, 2, NOW() - INTERVAL 15 DAY, CURDATE(), 'pharmacy-historical', 'expired')`);
  await db.query(`INSERT INTO PRESCRIPTION_ITEMS
    (item_id, prescription_id, medicine_id, dosage, frequency, duration_days, quantity_prescribed, quantity_dispensed)
    VALUES (1, 1, 1, 'fixture', 'fixture', 1, 90, 0),
           (2, 1, 2, 'fixture', 'fixture', 1, 30, 10),
           (3, 2, 3, 'fixture', 'fixture', 1, 8, 8),
           (4, 3, 4, 'fixture', 'fixture', 1, 700, 500),
           (5, 3, 6, 'fixture', 'fixture', 1, 7, 7)`);
  await db.query(`INSERT INTO INVENTORY_LOGS (batch_id, prescription_item_id, quantity_change, transaction_type, performed_by, created_at)
    VALUES (2, 2, -6, 'dispense', 2, NOW()), (3, 2, -4, 'dispense', 2, NOW()),
           (2, NULL, -2, 'dispense', 3, NOW()), (2, 2, 3, 'return', 2, NOW()),
           (2, NULL, -12, 'return', 3, NOW()), (2, NULL, 100, 'receive', 3, NOW()),
           (4, 3, -8, 'dispense', 2, NOW()), (4, 3, 8, 'return', 2, NOW()),
           (5, 4, -500, 'dispense', 2, NOW() - INTERVAL 15 DAY),
           (6, 5, -7, 'dispense', 2, NOW() - INTERVAL 15 DAY), (6, 5, 7, 'return', 2, NOW())`);

  const response = await request('/analytics/summary', nurse);
  assert.equal(response.status, 200);
  const { pharmacy } = await response.json();
  assert.equal(pharmacy.windowDays, 14);
  assert.deepEqual(pharmacy.dispensing.map(/* Normalize the activity quantities before comparing expected prescription and stock movements. */ row => [
    row.medicine_id, Number(row.quantity_prescribed), Number(row.quantity_dispensed),
    Number(row.quantity_returned), Number(row.net_dispensed),
  ]), [
    [2, 30, 12, 3, 9], [3, 0, 8, 8, 0], [6, 0, 0, 7, -7],
    [1, 90, 0, 0, 0], [4, 0, 0, 0, 0], [5, 0, 0, 0, 0],
  ]);
  const nurseResponse = await request('/inventory/reorder-suggestions', { userId: 3, roles: ['NURSE'] });
  assert.equal(nurseResponse.status, 200);
  // Keep items that need replenishment from the nurse reorder response.
  const nursePriorities = (await nurseResponse.json()).filter(row => row.stock_status !== 'ADEQUATE');
  assert.deepEqual(pharmacy.inventory.reorderPriorities.map(/* Extract medicine IDs in the response's recommended order. */ row => row.medicine_id), [5, 3]);
  assert.deepEqual(
    pharmacy.inventory.reorderPriorities.map(/* Select the dashboard recommendation fields shared with the reorder endpoint. */ ({ medicine_id, total_stock_on_hand, suggested_reorder_qty }) =>
      [medicine_id, total_stock_on_hand, suggested_reorder_qty]),
    nursePriorities.map(/* Select matching fields from the nurse's reorder results for comparison. */ ({ medicine_id, total_stock_on_hand, suggested_reorder_qty }) =>
      [medicine_id, total_stock_on_hand, suggested_reorder_qty]),
  );
});

// Verify that a Super Admin can grant and revoke incident archive access while responder and patient access
// still works.
test('a Super Admin can grant and revoke incident archive access while responder and patient access still works', { skip }, async t => {
  const db = await fixture(t);
  await db.query(`INSERT INTO EMERGENCY_ALERTS (alert_id, user_id, location, created_at, resolved_at, status)
    VALUES (1, 5, ST_GeomFromText('POINT(0 0)', 4326), NOW() - INTERVAL 1 MINUTE, NOW(), 'resolved')`);
  await db.query(`INSERT INTO INCIDENT_REPORTS (report_id, alert_id, patient_user_id, documented_by, resolved_at, incident_details, pdf_s3_key)
    VALUES (1, 1, 5, 4, NOW(), 'Fixture archived narrative', 'incident-reports/fixture.pdf')`);
  const { s3 } = await import('../src/utils/s3Vault.js');
  // Return a fixture PDF body in place of an object-storage download.
  t.mock.method(s3, 'send', async () => ({ Body: [Buffer.from('%PDF fixture')] }));
  const { request } = await mountedApi(t);
  const superAdmin = { userId: 1, roles: ['ADMIN'] };
  const catalog = await request('/admin/permissions', superAdmin);
  assert.ok((await catalog.json()).permissions.some(/* Locate the incident archive grant in the permissions catalog. */ permission => permission.code === 'INCIDENT_RECORDS_VIEW'));

  const create = await request('/admin/users', {
    ...superAdmin, method: 'POST', json: {
      first_name: 'Fixture', last_name: 'Reviewer', email: 'fixture-reviewer@example.test',
      password: 'Z7!aQ3#rT9%w', role_code: 'ADMIN', admin_permissions: ['INCIDENT_RECORDS_VIEW'],
    },
  });
  const created = await create.json();
  assert.equal(create.status, 201, created.error);
  const reviewer = { userId: created.userId, roles: ['ADMIN'] };
  const paths = ['/emergency/incident-reports', '/emergency/incident-reports/1/pdf', '/documents/incident-reports/1/pdf'];
  const pending = await request('/emergency/incident-reports/pending', reviewer);
  assert.equal(pending.status, 403, 'Operational reports still require responder access');
  for (const path of paths) {
    const response = await request(path, reviewer);
    assert.equal(response.status, 200, path);
    if (path.endsWith('/pdf')) assert.equal(await response.text(), '%PDF fixture');
    else assert.equal((await response.json())[0].reportId, 1);
  }

  const revoke = await request(`/admin/users/${created.userId}/permissions`, {
    ...superAdmin, method: 'PUT', json: { admin_permissions: ['USERS_MANAGE'] },
  });
  assert.equal(revoke.status, 200, await revoke.text());
  for (const path of paths) {
    const response = await request(path, reviewer);
    assert.equal(response.status, 403, path);
    assert.equal((await response.json()).requiredPermission, 'INCIDENT_RECORDS_VIEW');
  }
  const adminArchive = await request('/emergency/incident-reports', superAdmin);
  assert.equal(adminArchive.status, 200);
  assert.equal((await adminArchive.json())[0].reportId, 1);
  const patientPdf = await request('/documents/incident-reports/1/pdf', { userId: 5, roles: ['STUDENT'] });
  assert.equal(patientPdf.status, 200);
  assert.equal(await patientPdf.text(), '%PDF fixture');
  const prefill = await request('/emergency/1/incident-report', { userId: 4, roles: ['EMERGENCY_RESPONDER'] });
  assert.equal(prefill.status, 200);
  assert.deepEqual((await prefill.json()).report, { reportId: 1 });
});

// Verify that multi-role incident rows stay unique and concurrent responders cannot reverse a transition.
test('multi-role incident rows stay unique and concurrent responders cannot reverse a transition', { skip }, async t => {
  const db = await fixture(t);
  await db.query("INSERT IGNORE INTO USER_ROLES (user_id, role_id) SELECT 5, role_id FROM ROLES WHERE code = 'FACULTY'");
  await db.query("UPDATE USERS SET is_qualified_responder = 1 WHERE user_id = 7");
  const [qualification] = await db.query("INSERT INTO RESPONDER_APPLICATIONS (user_id,status,requested_level,form) VALUES (7,'approved','community',JSON_OBJECT('synthetic',TRUE))");
  await db.query("INSERT INTO RESPONDER_APPOINTMENTS (user_id,application_id,level,approved_by,starts_at,expires_at) VALUES (7,?,'community',2,UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 YEAR))",[qualification.insertId]);
  await db.query(`INSERT INTO EMERGENCY_ALERTS (alert_id, user_id, location, location_label)
    VALUES (1, 5, ST_GeomFromText('POINT(0 0)', 4326), 'Campus gate')`);
  const { request, emit } = await mountedApi(t);
  const active = await request('/emergency/active', { userId: 7, roles: ['FACULTY'] });
  assert.equal(active.status, 200);
  const rows = await active.json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].formattedAddress, 'Campus gate');
  assert.equal(rows[0].medicalDetailsRedacted, true);
  assert.equal('blood_type' in rows[0], false);
  // Submit an emergency status change with the selected caller credentials.
  const change = (status, options) => request('/emergency/1/status', {
    ...options, method: 'PATCH', json: { status },
  });
  for (const status of ['dispatched', 'resolved', 'false_alarm']) {
    assert.equal((await change(status, { userId: 7, roles: ['FACULTY'] })).status, 403);
  }
  assert.equal((await change('acknowledged', { userId: 7, roles: ['FACULTY'] })).status, 200);
  assert.equal((await change('dispatched')).status, 200);
  const stale = await change('acknowledged');
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).currentStatus, 'dispatched');
  emit.mock.resetCalls();
  const results = await Promise.all([
    change('resolved'),
    change('false_alarm', { userId: 4, roles: ['EMERGENCY_RESPONDER'] }),
  ]);
  assert.deepEqual(results.map(/* Extract status codes from the competing transition attempts. */ response => response.status).sort(), [200, 409]);
  // Collect realtime events produced by successful alert status changes.
  const updates = emit.mock.calls.filter(call => call.arguments[0] === 'emergency:status_change');
  assert.ok(updates.length > 0);
  assert.equal(new Set(updates.map(/* Extract the alert state from each notification payload. */ call => call.arguments[1].status)).size, 1);
});

// Verify that device rotation preserves other installations and logout removes only its registration.
test('device rotation preserves other installations and logout removes only its registration', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const id = 'a'.repeat(32), other = 'b'.repeat(32);
  // Register a test push token and its installation's duty mode.
  const register = (token, installation_id, sos_mode) => request('/profile/fcm-token', {
    method: 'POST', json: { fcm_token: token, installation_id, sos_mode },
  });
  assert.equal((await register('first-token', id, 'quiet')).status, 200);
  assert.equal((await register('second-device', other, 'on_duty')).status, 200);
  assert.equal((await register('rotated-token')).status, 200);
  assert.equal((await register('rotated-token', id, 'off_duty')).status, 200);
  const [rows] = await db.query('SELECT fcm_token, sos_mode FROM DEVICE_TOKENS WHERE user_id = 2 ORDER BY fcm_token');
  assert.deepEqual(rows, [
    { fcm_token: 'rotated-token', sos_mode: 'off_duty' },
    { fcm_token: 'second-device', sos_mode: 'on_duty' },
  ]);
  assert.equal((await request('/auth/logout', { method: 'POST', json: { installation_id: id } })).status, 200);
  const [remaining] = await db.query('SELECT installation_id FROM DEVICE_TOKENS WHERE user_id = 2');
  assert.deepEqual(remaining, [{ installation_id: other }]);
});

// Verify that concurrent incident filing publishes a single report after commit.
test('draft revisions serialize and filing clears private drafts without expiring old work', { skip }, async t => {
  const db = await fixture(t);
  await db.query(`INSERT INTO EMERGENCY_ALERTS (alert_id, user_id, location, created_at, resolved_at, status)
    VALUES (1, 5, ST_GeomFromText('POINT(0 0)', 4326), NOW() - INTERVAL 3 DAY, NOW() - INTERVAL 2 DAY, 'resolved')`);
  const { saveDraft, readDraft } = await import('../src/emergency/reportDrafts.js');
  const { fileIncidentReport } = await import('../src/emergency/fileIncidentReport.js');
  const { readHistoryPage } = await import('../src/emergency/historyRead.js');
  const { historyOptions } = await import('../src/emergency/historyQuery.js');
  const body = { revision: 0, incidentDetails: 'Private draft fixture', treatmentNotes: '', resolvedAt: null, defer: true };
  await Promise.all([saveDraft({ alertId: 1, authorId: 4, body }), saveDraft({ alertId: 1, authorId: 2, body: { ...body, incidentDetails: 'Other private draft fixture' } })]);
  const competing = await Promise.allSettled([
    saveDraft({ alertId: 1, authorId: 4, body: { ...body, revision: 1, incidentDetails: 'First replacement' } }),
    saveDraft({ alertId: 1, authorId: 4, body: { ...body, revision: 1, incidentDetails: 'Second replacement' } }),
  ]);
  assert.equal(competing.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(competing.find(result => result.status === 'rejected').reason.code, 'DRAFT_REVISION_CONFLICT');
  assert.equal((await readDraft(1, 4)).revision, 2);
  assert.equal((await readDraft(1, 2)).incidentDetails, 'Other private draft fixture');
  const pending = await readHistoryPage(4, 'pending', historyOptions({}, 'pending'));
  assert.equal(pending.records.length, 1);
  assert.equal(pending.records[0].hasDraft, true);
  assert.ok(pending.records[0].deferredAt);
  const filings = await Promise.allSettled([4, 2].map(responderId => fileIncidentReport({ alertId: 1, responderId, incidentDetails: 'Final fixture report', treatmentNotes: '' })));
  assert.equal(filings.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(filings.find(result => result.status === 'rejected').reason.code, 'REPORT_ALREADY_FILED');
  const [[drafts]] = await db.query('SELECT COUNT(*) n FROM INCIDENT_REPORT_DRAFTS WHERE alert_id = 1');
  assert.equal(drafts.n, 0);
  assert.deepEqual((await readHistoryPage(4, 'pending', historyOptions({}, 'pending'))).records, []);
  assert.equal((await readHistoryPage(4, 'filed', historyOptions({ period: 'all' }, 'filed'))).records.length, 1);
});

test('concurrent incident filing publishes a single report after commit', { skip }, async t => {
  const db = await fixture(t);
  await db.query(`INSERT INTO EMERGENCY_ALERTS (alert_id, user_id, location, created_at, resolved_at, status)
    VALUES (1, 5, ST_GeomFromText('POINT(0 0)', 4326), NOW() - INTERVAL 1 MINUTE, NOW(), 'resolved')`);
  const { s3 } = await import('../src/utils/s3Vault.js');
  const uploaded = Promise.withResolvers();
  // Record how many reports were committed when PDF upload began.
  const upload = t.mock.method(s3, 'send', async () => {
    const [[row]] = await db.query('SELECT COUNT(*) AS reports FROM INCIDENT_REPORTS');
    uploaded.resolve(row.reports);
    return {};
  });
  const { request, emit } = await mountedApi(t);
  const options = { userId: 4, roles: ['EMERGENCY_RESPONDER'], method: 'POST', headers: { 'X-Client-Instance-Id': 'fdb4b48e-1985-48ca-85ea-168d48ed047a' }, json: { incident_details: 'Fixture incident report' } };
  const pendingPath = '/emergency/incident-reports/pending?summary=1';
  const [pending] = await (await request(pendingPath, { userId: 4, roles: options.roles })).json();
  assert.equal(pending.alertId, 1);
  assert.deepEqual(Object.keys(pending).sort(), ['alertId', 'resolvedAt']);
  const responses = await Promise.all([
    request('/emergency/1/incident-report', options),
    request('/emergency/1/incident-report', options),
  ]);
  assert.deepEqual(responses.map(/* Extract response codes from both concurrent incident report submissions. */ response => response.status).sort(), [201, 409]);
  // Locate the duplicate submission's conflict response.
  const duplicate = responses.find(response => response.status === 409);
  assert.equal((await duplicate.json()).code, 'REPORT_ALREADY_FILED');
  // Locate the successful incident report creation response.
  await responses.find(response => response.status === 201).json();
  assert.deepEqual(await (await request(pendingPath, { userId: 4, roles: options.roles })).json(), []);
  assert.ok(emit.mock.calls.some(/* Confirm realtime delivery of the incident report filing event. */ call => call.arguments[0] === 'emergency:incident_reported'));
  const [[audit]] = await db.query("SELECT COUNT(*) AS count FROM AUDIT_LOGS WHERE table_affected = 'INCIDENT_REPORTS'");
  assert.equal(audit.count, 1);
  const waitForUpload = AbortSignal.timeout(4_000);
  // Return the upload result in the race's expected array form.
  const [reports] = await Promise.race([uploaded.promise.then(value => [value]), once(waitForUpload, 'abort').then(/* Return an empty result when the test times out waiting for upload. */ () => [])]);
  assert.equal(reports, 1);
  assert.equal(upload.mock.callCount(), 1);
  let pdfKey;
  for (let attempt = 0; attempt < 40 && !pdfKey; attempt++) {
    const [[report]] = await db.query('SELECT pdf_s3_key FROM INCIDENT_REPORTS');
    pdfKey = report.pdf_s3_key;
    if (!pdfKey) await setTimeout(25);
  }
  assert.ok(pdfKey);
});


// Verify that PDF recovery skips another process holding the database lock and then resumes.
test('PDF recovery skips another process holding the database lock and then resumes', { skip }, async t => {
  const db = await fixture(t);
  const { backfillDocumentPdfs } = await import('../src/workers/documentPdfBackfillWorker.js');
  const connection = await db.getConnection();
  try {
    await connection.query("SELECT GET_LOCK(CONCAT('valetudo-pdfs:', SHA1(LOWER(DATABASE()))), 0)");
    assert.deepEqual(await backfillDocumentPdfs(), { skipped: true });
  } finally {
    try {
      await connection.query("SELECT RELEASE_LOCK(CONCAT('valetudo-pdfs:', SHA1(LOWER(DATABASE()))))");
    } finally {
      connection.release();
    }
  }
  const result = await backfillDocumentPdfs();
  assert.equal(result.degraded, false);
  assert.equal(result.metrics.attempted, 0);
});


test('formulary staff can add ingredients after reviewing similar names', { skip }, async t => {
  const db = await fixture(t);
  await formularyIngredients.schema(db);
  await db.query("INSERT INTO FORMULARY_INGREDIENTS (name) VALUES ('Synthetic compound A')");
  const { request } = await mountedApi(t);
  const nurse = { userId: 3, roles: ['NURSE'] };
  const register = (name, reviewed_ingredients = [], user = nurse) => request('/inventory/ingredients', {
    ...user, method: 'POST', json: { name, reviewed_ingredients },
  });

  assert.equal((await register('Independent ingredient', [], { userId: 5, roles: ['STUDENT'] })).status, 403);
  assert.equal((await register('  ')).status, 400);
  const unreviewed = await register('Synthetic compound B');
  assert.equal(unreviewed.status, 409);
  assert.deepEqual((await unreviewed.json()).similarIngredients, ['Synthetic compound A']);
  const twoTypos = await register('Synthetiq compound B');
  assert.equal(twoTypos.status, 409);
  assert.deepEqual((await twoTypos.json()).similarIngredients, ['Synthetic compound A']);
  assert.equal((await register('Synthetic compound B', ['Synthetic compound A'])).status, 201);

  const attempts = await Promise.all([register('Independent ingredient'), register(' Independent   ingredient ')]);
  assert.deepEqual(attempts.map(attempt => attempt.status).sort(), [200, 201]);
  for (const attempt of attempts) assert.equal((await attempt.json()).ingredientName, 'Independent ingredient');
  const existing = await register(' independent INGREDIENT ');
  assert.equal(existing.status, 200);
  assert.equal((await existing.json()).ingredientName, 'Independent ingredient');

  const response = await request('/inventory/ingredients', nurse);
  assert.deepEqual(await response.json(), ['Independent ingredient', 'Synthetic compound A', 'Synthetic compound B']);
  const [[audit]] = await db.query("SELECT COUNT(*) AS n FROM AUDIT_LOGS WHERE table_affected = 'FORMULARY_INGREDIENTS'");
  assert.equal(audit.n, 2);

  const medicine = await request('/inventory/medicines', {
    ...nurse, method: 'POST',
    json: { name: 'Fixture brand', generic_name: 'Independent ingredient', form: 'Tablet', strength: '10 mg' },
  });
  assert.equal(medicine.status, 201);
});

test('formulary only accepts listed ingredients and uses their stored spelling', { skip }, async t => {
  const db = await fixture(t);
  const { request, emit } = await mountedApi(t);
  await db.query(`INSERT INTO MEDICINES (name, generic_name, form, strength, unit)
    VALUES ('Training Aspirin', 'Aspirin', 'Tablet', '325 mg', 'pcs')`);
  await formularyIngredients.schema(db);
  await formularyIngredients.data(db);

  const nurse = { userId: 3, roles: ['NURSE'] };
  const choices = await request('/inventory/ingredients', nurse);
  assert.equal(choices.status, 200);
  assert.deepEqual(await choices.json(), ['Aspirin']);

  const medicine = { name: 'Training Aspirin', generic_name: 'Aspirinn', form: 'Tablet', strength: '500mg' };
  const register = generic_name => request('/inventory/medicines', {
    ...nurse, method: 'POST', json: { ...medicine, generic_name },
  });
  const rejected = await register('Aspirinn');
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /choose a generic active ingredient/i);
  assert.equal(emit.mock.calls.filter(call => call.arguments[0] === 'inventory:updated').length, 0);

  const created = await register(' ASPIRIN ');
  assert.equal(created.status, 201);
  const { medicineId } = await created.json();
  const [[saved]] = await db.query('SELECT generic_name FROM MEDICINES WHERE medicine_id = ?', [medicineId]);
  assert.equal(saved.generic_name, 'Aspirin');
});

test('formulary blocks duplicate registrations, including concurrent submissions', { skip }, async t => {
  const db = await fixture(t);
  await formularyIngredients.schema(db);
  await db.query("INSERT INTO FORMULARY_INGREDIENTS (name) VALUES ('Fixture'), ('Fixture alternate spelling')");
  const { request, emit } = await mountedApi(t);
  const nurse = { userId: 3, roles: ['NURSE'] };
  const medicine = { name: 'Fixture Brand', generic_name: 'Fixture', form: 'Syrup', strength: '10 mg / 5 mL' };
  const variant = { ...medicine, name: ' fixture   BRAND ', form: 'SYRUP', strength: '10MG/5ML' };
  const register = json => request('/inventory/medicines', { ...nurse, method: 'POST', json });

  const attempts = await Promise.all([register(medicine), register(variant)]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 409]);
  const { medicineId } = await attempts.find(response => response.status === 201).json();
  const conflict = await attempts.find(response => response.status === 409).json();
  assert.match(conflict.error, /already exists in the formulary/);
  assert.equal(emit.mock.calls.filter(call => call.arguments[0] === 'inventory:updated').length, 1);
  const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM AUDIT_LOGS WHERE table_affected = 'MEDICINES'");
  assert.equal(n, 1);

  assert.equal((await register({ ...variant, generic_name: 'Fixture alternate spelling', unit: 'bottle' })).status, 409);
  assert.equal((await register({ ...medicine, strength: '20 mg/5 mL' })).status, 201);
  assert.equal((await register({ ...medicine, form: 'Suspension' })).status, 201);
  assert.equal((await register({ ...medicine, name: 'Another Fixture Brand' })).status, 201);

  const archived = await request(`/inventory/medicines/${medicineId}`, { ...nurse, method: 'DELETE' });
  assert.equal(archived.status, 200);
  assert.equal((await register(variant)).status, 201);
});

test('formulary requires review of each current possible duplicate before saving a similar brand', { skip }, async t => {
  const db = await fixture(t);
  await formularyIngredients.schema(db);
  await db.query("INSERT INTO FORMULARY_INGREDIENTS (name) VALUES ('Ascorbic acid'), ('Different ingredient')");
  const { request, emit } = await mountedApi(t);
  const medicine = { name: 'Training ascorbic acid', generic_name: 'Ascorbic acid', form: 'Tablet', strength: '500 mg' };
  const register = json => request('/inventory/medicines', { userId: 3, roles: ['NURSE'], method: 'POST', json });

  const original = await register(medicine);
  assert.equal(original.status, 201);
  const { medicineId } = await original.json();
  for (const name of [
    'Training ascorbic acidd', 'Training ascorbic aci', 'Training ascorbic acit',
    'Training ascorbic apidd', 'Training ascorbic aicd',
  ]) {
    const response = await register({ ...medicine, name, generic_name: ' ascorbic ACID ', strength: '500MG' });
    assert.equal(response.status, 409);
    assert.deepEqual((await response.json()).possibleDuplicates, [{ medicine_id: medicineId, ...medicine }]);
  }
  const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM AUDIT_LOGS WHERE table_affected = 'MEDICINES'");
  assert.equal(n, 1);
  assert.equal(emit.mock.calls.filter(call => call.arguments[0] === 'inventory:updated').length, 1);

  const other = await register({ ...medicine, name: 'Training ascorbic acidx', reviewed_medicine_ids: [medicineId] });
  assert.equal(other.status, 201);
  const { medicineId: otherId } = await other.json();
  const reviewedDraft = { ...medicine, name: 'Training ascorbic acidd', reviewed_medicine_ids: [medicineId] };
  const staleReview = await register(reviewedDraft);
  assert.equal(staleReview.status, 409);
  assert.deepEqual((await staleReview.json()).possibleDuplicates.map(match => match.medicine_id), [medicineId, otherId]);
  const confirmed = { ...reviewedDraft, reviewed_medicine_ids: [medicineId, otherId] };
  assert.equal((await register(confirmed)).status, 201);
  const duplicate = await register(confirmed);
  assert.equal(duplicate.status, 409);
  assert.match((await duplicate.json()).error, /already exists in the formulary/);

  assert.equal((await register({ ...medicine, name: 'Training ascorbic acud', generic_name: 'Different ingredient' })).status, 201);
  assert.equal((await register({ ...medicine, name: 'Training ascorbic acidd', strength: '250 mg' })).status, 201);
});

// Verify that formulary preserves zero reorder level and rejects deductions from archived lots.
test('formulary preserves zero reorder level and rejects deductions from archived lots', { skip }, async t => {
  const db = await fixture(t);
  await formularyIngredients.schema(db);
  await db.query("INSERT INTO FORMULARY_INGREDIENTS (name) VALUES ('Fixture')");
  const { request } = await mountedApi(t);
  const nurse = { userId: 3, roles: ['NURSE'] };
  const created = await request('/inventory/medicines', {
    ...nurse, method: 'POST',
    json: { name: 'Fixture', generic_name: 'Fixture', form: 'Tablet', strength: '10mg', reorder_level: 0 },
  });
  assert.equal(created.status, 201);
  const { medicineId } = await created.json();
  const [[medicine]] = await db.query('SELECT reorder_level FROM MEDICINES WHERE medicine_id = ?', [medicineId]);
  assert.equal(medicine.reorder_level, 0);
  const [lot] = await db.query(
    `INSERT INTO MEDICINE_BATCHES (medicine_id, batch_no, manufacture_date, expiry_date, quantity_on_hand, deleted_at)
     VALUES (?, 'archived', CURDATE() - INTERVAL 1 DAY, CURDATE() + INTERVAL 1 DAY, 2, NOW())`,
    [medicineId],
  );
  const rejected = await request('/inventory/deduct', {
    ...nurse, method: 'POST', json: { batch_id: lot.insertId, quantity_deducted: 1 },
  });
  assert.equal(rejected.status, 400);
  const [[stock]] = await db.query('SELECT quantity_on_hand FROM MEDICINE_BATCHES WHERE batch_id = ?', [lot.insertId]);
  assert.equal(stock.quantity_on_hand, 2);
});

test('formulary rejects duplicate registration and stock-in adds to the existing lot', { skip }, async t => {
  const db = await fixture(t);
  const { request } = await mountedApi(t);
  const nurse = { userId: 3, roles: ['NURSE'], method: 'POST' };
  const medicine = { name: 'Demo Paracetamol', generic_name: 'Paracetamol', form: 'Tablet', strength: '500 mg', unit: 'pcs' };
  const register = fields => request('/inventory/medicines', { ...nurse, json: { ...medicine, ...fields } });
  const results = await Promise.all([register({}), register({ name: ' demo  paracetamol ', strength: '500MG' })]);
  assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
  const { medicineId } = await results.find(response => response.status === 201).json();
  const { error } = await results.find(response => response.status === 409).json();
  assert.match(error, /already in the formulary/);

  const typo = await register({ name: 'Demo Paracetmaol', generic_name: 'paracetamol', form: 'tablet' });
  assert.equal(typo.status, 409);
  assert.equal((await register({ name: 'DEMO PARACETAMOL', strength: '250 mg' })).status, 409);
  const [[{ count }]] = await db.query('SELECT COUNT(*) AS count FROM MEDICINES');
  assert.equal(count, 1);

  const lot = { medicine_id: medicineId, batch_no: 'FORMULARY-TEST', manufacture_date: '2025-01-01', expiry_date: '2099-01-01' };
  for (const [quantity_received, quantityOnHand] of [[60, 60], [25, 85]]) {
    const response = await request('/inventory/receive', { ...nurse, json: { ...lot, quantity_received } });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).quantityOnHand, quantityOnHand);
  }
  const catalog = await request('/inventory/medicines', { ...nurse, method: 'GET' });
  const [entry] = (await catalog.json()).filter(row => row.medicine_id === medicineId);
  assert.equal(Number(entry.available_stock), 85);

  for (const different of [{ form: 'Capsule' }, { unit: 'box' },
    { generic_name: 'Ibuprofen' }, { name: 'Demo Paracetamol XR' }]) {
    assert.equal((await register(different)).status, 201);
  }
  await db.query(
    `INSERT INTO MEDICINES (name, generic_name, form, strength, unit) VALUES ('demo paracetamol', 'Paracetamol', 'Tablet', '500mg', 'pcs')`,
  );
  assert.equal((await register({})).status, 409);
});

// Verify that concurrent prescription cancellations return stock and write the return ledger once.
test('concurrent prescription cancellations return stock and write the return ledger once', { skip }, async t => {
  const db = await fixture(t);
  const { request, emit } = await mountedApi(t);
  await db.query("INSERT INTO MEDICINES (medicine_id, name, generic_name, form, strength, unit) VALUES (1, 'Fixture', 'Fixture', 'Tablet', '10mg', 'pcs')");
  await db.query(`INSERT INTO MEDICINE_BATCHES (batch_id, medicine_id, batch_no, manufacture_date, expiry_date, quantity_on_hand)
    VALUES (1, 1, 'fixture', CURDATE() - INTERVAL 1 DAY, CURDATE() + INTERVAL 1 DAY, 3)`);
  await db.query("INSERT INTO EMR_RECORDS (emr_id, patient_user_id, doctor_user_id, chief_complaint, diagnosis) VALUES (1, 1, 2, 'fixture', 'fixture')");
  await db.query("INSERT INTO PRESCRIPTIONS (prescription_id, emr_id, patient_user_id, doctor_user_id, expires_at, qr_token) VALUES (1, 1, 1, 2, CURDATE(), 'fixture-cancel')");
  await db.query("INSERT INTO PRESCRIPTION_ITEMS (item_id, prescription_id, medicine_id, dosage, frequency, duration_days) VALUES (1, 1, 1, '10mg', 'daily', 1)");
  await db.query("INSERT INTO INVENTORY_LOGS (batch_id, prescription_item_id, quantity_change, transaction_type, performed_by) VALUES (1, 1, -2, 'dispense', 2)");
  // Submit cancellation for the fixture prescription.
  const cancel = () => request('/documents/prescriptions/1/cancel', { method: 'PATCH', json: { reason: 'Fixture' } });
  const results = await Promise.all([cancel(), cancel()]);
  assert.deepEqual(results.map(/* Extract the HTTP statuses from the concurrent cancellation requests. */ response => response.status).sort(), [200, 409]);
  assert.equal((await results.find(/* Locate the cancellation that received a conflict. */ response => response.status === 409).json()).code, 'INVALID_STATE');
  const [returns] = await db.query("SELECT quantity_change FROM INVENTORY_LOGS WHERE transaction_type = 'return'");
  assert.deepEqual(returns, [{ quantity_change: 2 }]);
  const [[stock]] = await db.query('SELECT quantity_on_hand FROM MEDICINE_BATCHES WHERE batch_id = 1');
  assert.equal(stock.quantity_on_hand, 5);
  assert.equal(emit.mock.calls.filter(/* Select inventory refresh events emitted after cancellation. */ call => call.arguments[0] === 'inventory:updated').length, 1);
});
