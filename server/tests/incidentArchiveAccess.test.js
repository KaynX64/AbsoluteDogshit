import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.DB_PASSWORD ||= 'fixture-password';
const { pool } = await import('../src/db/pool.js');
const { requireIncidentRecordsView, requireIncidentRecordsViewForAdmin } = await import('../src/emergency/incidentRecordAccess.js');

async function archiveAccess(t, roles, grants, guard = requireIncidentRecordsView) {
  t.mock.method(pool, 'query', async sql => {
    assert.match(sql, /FROM ADMIN_PERMISSIONS/, 'Archive review must not require a responder appointment');
    return [grants.map(code => ({ code }))];
  });
  const result = { allowed: false, status: null, body: null };
  const res = {
    status(value) { result.status = value; return this; },
    json(value) { result.body = value; return this; },
  };
  await guard({ user: { user_id: 1, roles } }, res, () => { result.allowed = true; });
  return result;
}

test('Super Admin can review the archive without responder qualification', async t => {
  assert.equal((await archiveAccess(t, ['ADMIN'], ['SUPER_ADMIN'])).allowed, true);
});

test('legacy full administrator can review the archive without grant rows', async t => {
  assert.equal((await archiveAccess(t, ['ADMIN'], [])).allowed, true);
});

test('Limited Admin needs the archive grant, including when holding a clinical role', async t => {
  const allowed = await archiveAccess(t, ['ADMIN'], ['INCIDENT_RECORDS_VIEW']);
  assert.equal(allowed.allowed, true);
  t.mock.restoreAll();
  const denied = await archiveAccess(t, ['ADMIN', 'DOCTOR'], ['USERS_MANAGE']);
  assert.equal(denied.allowed, false);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.requiredPermission, 'INCIDENT_RECORDS_VIEW');
});

test('operational staff cannot use the administrative archive without ADMIN', async t => {
  const result = await archiveAccess(t, ['DOCTOR'], []);
  assert.equal(result.allowed, false);
  assert.equal(result.status, 403);
});

test('patient document requests proceed to their existing ownership checks', async t => {
  const result = await archiveAccess(t, ['STUDENT'], [], requireIncidentRecordsViewForAdmin);
  assert.equal(result.allowed, true);
});

test('administrator document requests still require the archive grant', async t => {
  const result = await archiveAccess(t, ['ADMIN'], ['USERS_MANAGE'], requireIncidentRecordsViewForAdmin);
  assert.equal(result.allowed, false);
  assert.equal(result.status, 403);
});
