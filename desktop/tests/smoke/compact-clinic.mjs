import { verifyResponderQualifications } from './responder-qualifications.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { installFixtures } from './workflows.mjs';
import { verifyResponderActions } from './responder-actions.mjs';
import { verifyResponderHistory } from './responder-history.mjs';
import { verifyAccountLayout } from './account-layout.mjs';
import { verifyRoundedSelects } from './rounded-selects.mjs';
import { verifyClinicThemes } from './clinic-themes.mjs';
import { verifyIncidentExports } from './incident-exports.mjs';
import { readAccountImport } from '../../../server/src/admin/accounts/accountImportInput.js';

// Renderer-only layout regressions: hidden Electron window, synthetic data,
// isolated profile and blocked network. No clinic account or database is used.
const temporary = await mkdtemp(join(tmpdir(), 'valetudo-compact-'));
const screenshots = resolve('dist/compact-clinic-checks');
await mkdir(screenshots, { recursive: true });
const entry = join(temporary, 'main.cjs');
await writeFile(entry, `
  const { app, BrowserWindow } = require('electron');
  const { join } = require('node:path');
  const { writeFileSync } = require('node:fs');
  app.whenReady().then(() => {
    const window = new BrowserWindow({ show: false, width: 1366, height: 768,
      webPreferences: { contextIsolation: true, nodeIntegration: false } });
    window.webContents.session.on('will-download', (_event, item) => {
      const filename = item.getFilename();
      item.setSavePath(join(__dirname, filename));
      item.once('done', (_event, state) => writeFileSync(join(__dirname, filename + '.state'), state));
    });
    window.loadURL('about:blank');
  });
`);
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
const app = spawn(resolve('node_modules/electron/dist/electron.exe'), [entry,
  '--remote-debugging-port=0', '--user-data-dir=' + join(temporary, 'profile'),
  '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
], { env: environment, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
try {
  const browserSocket = await new Promise((success, fail) => {
    let output = '';
    const timer = setTimeout(() => fail(Error('Electron debugging endpoint timed out: ' + output)), 15000);
    app.once('error', fail);
    app.stderr.on('data', chunk => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); success(match[1]); }
    });
  });
  const { host } = new URL(browserSocket);
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    target = (await (await fetch(`http://${host}/json/list`)).json()).find(item => item.type === 'page');
    if (!target) await delay(100);
  }
  assert.ok(target, 'Electron renderer exists');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, 'open');
  const pending = new Map();
  let id = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
  });
  const send = (method, params = {}) => new Promise((success, fail) => {
    const requestId = ++id;
    const timer = setTimeout(() => { pending.delete(requestId); fail(Error(method + ' timed out')); }, 15000);
    pending.set(requestId, message => {
      clearTimeout(timer); pending.delete(requestId);
      if (message.error) fail(Error(message.error.message)); else success(message.result);
    });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  const run = async expression => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const wait = async expression => {
    for (let i = 0; i < 100; i++) {
      if (await run(`Boolean(${expression})`)) return;
      await delay(100);
    }
    throw Error('Timed out: ' + expression);
  };
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installFixtures.toString()})({ themeMode: ${JSON.stringify(process.argv.includes('--dark') ? 'dark' : 'light')} });
    const fixtureFetch = window.fetch;
    let importUndone = false;
    window.fetch = async (input, options) => {
      const { pathname: path, searchParams } = new URL(input.url || input, location.href);
      const many = entry => Array.from({ length: 30 }, (_, index) => entry(index + 1));
      const date = '2026-11-20T08:00:00.000Z';
      if (path.endsWith('/emergency/live-response')) {
        smoke.state.liveMapReads = (smoke.state.liveMapReads || 0) + 1;
        if (smoke.state.holdLiveMapRead) {
          return new Promise((_resolve, reject) => {
            options.signal.addEventListener('abort', () => {
              smoke.state.liveMapReadAborted = options.signal.reason?.name === 'AbortError';
              reject(options.signal.reason);
            }, { once: true });
          });
        }
        if (smoke.state.liveMapDenied) return Response.json({}, { status: 403 });
        const asOf = Date.now();
        const incidents = [];
        const responders = [];
        if (!smoke.state.liveMapPrimaryClosed) {
          const patient = smoke.state.liveMapIncludePatientDetails
            ? { name: 'Fixture Student', studentNo: '0007123', bloodType: 'AB+', allergies: 'Penicillin' }
            : undefined;
          incidents.push({ id: 7, latitude: '16.0305', longitude: '120.23', status: 'triggered', address: 'Campus grounds',
            patient });
          responders.push({ id: 11, alertId: 7, name: 'Fixture Responder', latitude: smoke.state.responderLatitude || 16.0301,
            longitude: 120.231, accuracy: 8, updatedAt: asOf - (smoke.state.responderAge || 0) });
          if (smoke.state.liveMapMultiple) responders.push({ id: 12, alertId: 7, name: 'Second responder',
            latitude: 16.032, longitude: 120.228, accuracy: 6, updatedAt: asOf });
        }
        if (smoke.state.liveMapMultiple) {
          incidents.push({ id: 8, latitude: 16.03, longitude: 120.235, status: 'dispatched',
            patient: { name: 'Fixture Faculty', studentNo: null, bloodType: null, allergies: null } });
          responders.push({ id: 13, alertId: 8, name: 'Other incident responder',
            latitude: 16.028, longitude: 120.234, accuracy: 9, updatedAt: asOf });
        }
        return Response.json({ asOf, incidents, responders });
      }
      if (path.endsWith('/admin/db/tables')) return Response.json([
        { tableName: 'USERS' }, ...many(id => ({ tableName: 'FIXTURE_TABLE_' + id })),
      ]);
      if (path.endsWith('/admin/db/tables/USERS')) {
        const page = Number(searchParams.get('page'));
        const columns = many(id => ({ columnName: 'fixture_column_' + id, dataType: 'varchar' }));
        const rows = many(id => Object.fromEntries(columns.map(({ columnName }) => [columnName, 'Fixture record ' + ((page - 1) * 15 + id)]))).slice(0, 15);
        return Response.json({ tableName: 'USERS', page, columns, rows, totalPages: 2, totalRows: 30 });
      }
      if (path.endsWith('/admin/db/account-import/preview')) {
        const csv = await options.body.get('csv').text();
        if (!csv.includes('import-fixture-101@example.invalid')) return Response.json({ error: 'Wrong fixture CSV.' }, { status: 400 });
        const defaults = JSON.parse(options.body.get('defaults'));
        if (defaults.role_code !== 'STUDENT' || defaults.course !== 'Computing' ||
            ['department', 'position', 'specialty'].some(field => Object.hasOwn(defaults, field))) {
          return Response.json({ error: 'Expected only student profile defaults.' }, { status: 400 });
        }
        const accounts = csv.split('\\r\\n').slice(1).map(row => row.split(','));
        const hasErrors = accounts.some(([firstName]) => !firstName);
        return Response.json({
          ...(hasErrors ? {} : { batchId: 'fixture-batch', previewToken: 'fixture-preview' }),
          rows: accounts.map(([firstName, lastName, email, role, student_no, blood_type, height, weight, allergies], index) => ({
            line: index + 2, errors: firstName ? [] : ['First name is required.'], account: {
              firstName, lastName, email, role, active: true, profile: { student_no, course: 'Computing' },
              ...(blood_type ? { healthProfile: { blood_type, height: Number(height), weight: Number(weight), allergies } } : {}),
            },
          })),
        });
      }
      if (path.endsWith('/admin/db/account-import/commit')) {
        if (options.body.get('batchId') !== 'fixture-batch' || options.body.get('previewToken') !== 'fixture-preview') {
          return Response.json({ error: 'Missing preview confirmation.' }, { status: 400 });
        }
        const accounts = (await options.body.get('csv').text()).split('\\r\\n').slice(1);
        const credentials = accounts.map((row, index) => ({
          email: row.split(',')[2], password: 'fixture-password-only-' + index,
        }));
        return Response.json({ count: accounts.length, replayed: false, credentials }, { status: 201 });
      }
      if (path.endsWith('/admin/db/account-import/batches')) return Response.json({
        batches: [{ importerId: '7', batchId: 'fixture-batch', fileName: 'fixture-roster.csv', count: 101,
          createdAt: date, undoneAt: importUndone ? date : null }],
        hasMore: false,
      });
      if (path.endsWith('/admin/db/account-import/batches/7/fixture-batch/undo') && options.method === 'POST') {
        importUndone = true;
        return Response.json({ replayed: false });
      }
      if (path.endsWith('/admin/users') && options?.method === 'POST') {
        smoke.state.createdAccount = JSON.parse(options.body);
        return Response.json({ userId: 31 }, { status: 201 });
      }
      if (path.endsWith('/admin/users')) return Response.json(many(id => ({
        id, name: 'Fixture user ' + id, email: 'user' + id + '@example.invalid',
        role: ['STUDENT', 'DOCTOR', 'DENTIST', 'NURSE', 'FACULTY', 'NON_TEACHING', 'EMERGENCY_RESPONDER', 'ADMIN'][id % 8],
        status: id % 3 ? 'Active' : 'Suspended',
        archived_at: searchParams.get('archived') === 'true' ? new Date(Date.now() - (id + 0.5) * 86_400_000).toISOString() : null,
        is_qualified_responder: id % 2 === 0, admin_archetype: id % 8 === 7 ? 'super' : null,
      })));
      if (path.endsWith('/admin/permissions')) return Response.json({ caller: smoke.state.accountCaller || { is_super: true, codes: [] }, permissions: [
        'Manage user accounts', 'View audit & PHI logs', 'View system health', 'Data retention governance',
        'Manage qualified responders', 'View analytics', 'View clinic operations', 'View clinical analytics',
        'View pharmacy analytics', 'View campus headcount', 'View incident records', 'Export and print analytics', 'Use server Terminal', 'Database Studio',
      ].map((name, index) => ({ code: 'FIXTURE_PERMISSION_' + index, name, description: 'Synthetic permission description for campus account administration.', sort_order: index })) });
      if (path.endsWith('/admin/phi-access-logs')) return Response.json(many(id => ({
        id, viewer_name: 'Fixture viewer', viewer_role: 'NURSE', patient_name: 'Fixture patient',
        table_affected: 'EMR_RECORDS', accessed_at: date,
      })));
      if (path.endsWith('/admin/audit-logs')) return Response.json(many(id => {
        const exportFormat = ['csv', 'zip', 'all'][id - 1];
        return { id, user: 'Fixture actor', action: exportFormat ? 'EXPORT' : 'UPDATE',
          target: exportFormat ? 'INCIDENT_REPORTS' : 'Fixture target', created_at: date,
          ...(exportFormat ? { incident_export_period: '2024-02', incident_export_format: exportFormat, incident_export_count: '207' } : {}) };
      }));
      if (path.endsWith('/emergency/incident-reports/export/preview')) {
        const period = searchParams.get('period');
        (smoke.state.incidentPreviews ||= []).push(period);
        return Response.json({ count: period === '2022' ? 0 : 207 });
      }
      if (path.endsWith('/emergency/incident-reports/export')) {
        const period = searchParams.get('period');
        const format = searchParams.get('format');
        (smoke.state.incidentDownloads ||= []).push({ period, format });
        if (smoke.state.incidentDownloads.length === 1) {
          return Response.json({ error: 'Fixture export failed. Try again.' }, { status: 500 });
        }
        if (format === 'zip' && smoke.state.incidentDownloads.filter(entry => entry.format === format).length === 1) {
          return Response.json({ error: 'One or more report PDFs are still being prepared. Try again shortly.' }, { status: 503 });
        }
        const stem = format === 'all' ? 'HealthLink-Incident-Export-All-' : format === 'zip' ? 'HealthLink-Incident-PDFs-' : 'HealthLink-Incident-Records-';
        const isZip = format === 'all' || format === 'zip';
        const filename = stem + period.replace('..', '-to-') + '-1.' + (isZip ? 'zip' : format);
        return new Response('Fixture export data', { headers: {
          'Content-Disposition': 'attachment; filename="' + filename + '"',
          'Content-Type': isZip ? 'application/zip' : format === 'csv'
            ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        } });
      }
      if (path.includes('/emergency/incident-reports/') && path.endsWith('/pdf')) {
        return new Response('%PDF-1.4 fixture', { headers: { 'Content-Type': 'application/pdf' } });
      }
      if (path.endsWith('/emergency/incident-reports')) return Response.json(many(id => ({
        reportId: id, alertId: id, resolvedAt: date,
        incidentDetails: id === 1 ? 'Fixture incident ' + 'long-reference'.repeat(100) : 'Fixture incident',
        treatmentNotes: id === 1 ? 'Fixture treatment ' + 'long-reference'.repeat(100) : null,
        patient: { name: 'Fixture patient', roleLabel: 'Student' }, alert: { responseTimeSeconds: 60 },
        documentedByName: 'Fixture responder',
      })));
      if (path.endsWith('/prescriptions/review')) {
        smoke.state.rxReviews = (smoke.state.rxReviews || 0) + 1;
        return Response.json({ draft: JSON.parse(options.body), review_token: 'synthetic-review-token', safety: {
          coverage: 'not_checked', known_item_count: 0, unverified_item_keys: [], duplicate_groups: [], findings: [],
          scope: 'Synthetic local-rule coverage fixture. Allergies and current medicines require manual review.' } });
      }
      if (path.endsWith('/prescriptions') && options?.method === 'POST') {
        (smoke.state.rxSubmissions ||= []).push(options.body);
        if (smoke.state.rxSubmissions.length === 1) throw TypeError('Fixture lost response');
        return Response.json({prescriptionId: 423, emrId: 23, qrToken: 'fixture', pdfAvailable: false, replayed: true});
      }
      if (path.endsWith('/inventory/medicines')) return Response.json([{medicine_id: 1,
        name: 'Layout medicine', generic_name: 'Paracetamol', form: 'Tablet', strength: '500 mg', available_stock: 100, unit: 'pcs'}]);
      if (path.endsWith('/interactions/check')) return Response.json({blocking: false, hasInteractions: false, interactions: []});
      return fixtureFetch(input, options);
    };` });
  await send('Page.navigate', { url: pathToFileURL(resolve('dist/index.html')).href });
  await wait("document.querySelector('form input')");
  await run('smoke.login()');
  await wait("document.querySelector('#rx-frequency')");
  const checkClinicThemes = async () => {
    await run(`document.documentElement.dataset.titlebar = 'overlay';
      const title = document.createElement('header'); title.className = 'app-titlebar';
      title.textContent = 'Synthetic clinic layout check'; document.querySelector('#root').prepend(title);`);
    await verifyClinicThemes(run, wait, async (width, height) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    }, async name => {
      const capture = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(screenshots, name + '.png'), Buffer.from(capture.data, 'base64'));
    }, process.argv.includes('--dark') ? 'dark' : 'light');
  };
  if (process.argv.includes('--live-map-only')) {
    const mapLink = "Array.from(document.querySelectorAll('.sb-item')).find(item => item.textContent.includes('Emergency Response Map'))";
    assert.equal(await run(`Boolean(${mapLink})`), false, 'map navigation requires the live capability');
    await run("smoke.state.liveMapAllowed = true; window.dispatchEvent(new Event('focus'))");
    await wait(mapLink);
    await run(`(${mapLink}).click()`);
    const responderPin = "document.querySelector('.live-response-pin--responder')";
    await wait(responderPin);
    assert.equal(await run("document.querySelector('.live-response h1').textContent"), 'Emergency Response Map');
    assert.equal(await run("document.querySelectorAll('.live-response-pin').length"), 2);
    assert.ok(await run("document.querySelector('.live-response__map').clientWidth") >= 450, 'the map fills the workspace');
    assert.equal(await run("document.querySelectorAll('.live-response__map canvas').length"), 1, 'the campus map renders offline');
    assert.equal(await run("document.querySelector('.live-response__campus-label').textContent"), 'Pangasinan State University');
    assert.match(await run("document.querySelector('.live-response__attribution').textContent"), /OpenStreetMap contributors/);
    if (await run("Boolean(document.querySelector('.live-response__google-map, .live-response__map-notice'))")) {
      await wait("document.querySelector('.live-response__map-notice')?.textContent.includes('Showing the campus map')");
      assert.equal(await run("Boolean(document.querySelector('.live-response__google-map'))"), false);
    }
    const preview = "document.querySelector('#response-map-preview')";
    const responderRow = '[data-map-point="responder-11"]';
    const moveTo = async selector => {
      const position = await run(`(() => {
        const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position });
    };
    await moveTo('.live-response-pin--sos');
    await wait(`${preview}?.textContent.includes('Campus grounds')`);
    const previewFields = `Array.from(${preview}.querySelectorAll('dl div'), row =>
      [row.querySelector('dt').textContent, row.querySelector('dd').textContent])`;
    assert.deepEqual((await run(previewFields))[0], ['Patient details', 'Unavailable from server']);
    assert.doesNotMatch(await run(`${preview}.textContent`), /Not recorded/);
    await run('smoke.state.liveMapIncludePatientDetails = true');
    await wait(`${preview}?.textContent.includes('Fixture Student')`);
    assert.deepEqual(await run(previewFields), [
      ['Patient name', 'Fixture Student'], ['Student number', '0007123'],
      ['Blood type', 'AB+'], ['Allergies', 'Penicillin'],
      ['Coordinates', '16.030500, 120.230000'], ['Reported location', 'Campus grounds'],
      ['Status', 'Triggered'], ['Sharing responders', '1'],
    ]);
    await moveTo('.live-response-pin--responder');
    await wait(`${preview}?.textContent.includes('Fixture Responder')`);
    assert.match(await run(`${preview}.textContent`), /Incident.*SOS #7.*GPS accuracy.*±8 m.*Last update/);
    assert.equal(await run(`document.querySelector(${JSON.stringify(responderRow)}).getAttribute('aria-pressed')`), 'false');
    await moveTo('.live-response h1');
    await wait(`!${preview}`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await run('document.querySelector(\'[data-map-point="sos-7"]\').focus()');
    await wait(`${preview}?.textContent.includes('Fixture Student')`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await wait(`!${preview}`);
    await run("smoke.click('Fixture Responder', '.live-response__entry')");
    await wait(`${responderPin}.classList.contains('is-selected')`);
    const initialPosition = await run(`${responderPin}.style.transform`);
    await moveTo(responderRow);
    await wait(`${preview}?.textContent.includes('Fixture Responder')`);
    await run("smoke.state.responderLatitude = 16.031; smoke.state.responderAge = 22000");
    await wait(`${responderPin}.classList.contains('is-stale')`);
    await wait(`${preview}?.textContent.includes('22s ago')`);
    assert.match(await run(`${preview}.textContent`), /Delayed/);
    assert.notEqual(await run(`${responderPin}.style.transform`), initialPosition, 'GPS updates move the marker');
    assert.match(await run("document.querySelector('.live-response__roster').textContent"), /Last seen 22s ago/);
    const mapCanvas = "document.querySelector('.live-response__map canvas')";
    const readsBeforePause = await run(`smoke.mapCanvas = ${mapCanvas}; smoke.state.holdLiveMapRead = true; smoke.state.liveMapReads`);
    await wait(`smoke.state.liveMapReads > ${readsBeforePause}`);
    await run("smoke.click('Queue', '.sb-item')");
    await wait("document.querySelector('.live-response')?.hidden && smoke.state.liveMapReadAborted");
    await wait("document.querySelectorAll('.live-response-pin').length === 0");
    assert.equal(await run(`${mapCanvas} === smoke.mapCanvas`), true, 'leaving the map keeps its canvas mounted');
    const hiddenReads = await run('smoke.state.liveMapReads');
    await delay(4300);
    assert.equal(await run('smoke.state.liveMapReads'), hiddenReads, 'hidden map stops polling');
    await run(`smoke.state.holdLiveMapRead = false; smoke.state.responderAge = 0; (${mapLink}).click()`);
    await wait(`${responderPin} && !${responderPin}.classList.contains('is-stale')`);
    assert.equal(await run(`${mapCanvas} === smoke.mapCanvas`), true, 'returning refreshes pins on the retained map');
    assert.equal(await run('smoke.state.liveMapReads'), hiddenReads + 1);
    await run("smoke.state.liveMapMultiple = true");
    await wait("document.querySelectorAll('.live-response-pin').length === 5");
    await run("smoke.click('SOS #7', '.live-response__entry')");
    await wait("document.querySelectorAll('.live-response-pin').length === 3");
    assert.equal(await run("document.querySelectorAll('.live-response-pin--responder').length"), 2);
    assert.match(await run("document.querySelector('.live-response__roster').textContent"), /Responding to SOS #7/);
    assert.equal(await run("document.querySelector('.live-response__roster').textContent.includes('Other incident responder')"), false);
    await moveTo('[data-map-point="sos-8"]');
    await wait(`${preview}?.textContent.includes('SOS #8')`);
    assert.match(await run(`${preview}.textContent`), /Dispatched/);
    assert.doesNotMatch(await run(`${preview}.textContent`), /Reported location|Student number/);
    assert.deepEqual((await run(previewFields)).slice(0, 4), [
      ['Patient name', 'Fixture Faculty'], ['Blood type', 'Not recorded'], ['Allergies', 'Not recorded'],
      ['Coordinates', '16.030000, 120.235000'],
    ]);
    assert.ok(await run(`${preview}.getBoundingClientRect().left > document.querySelector('.live-response__map-frame').getBoundingClientRect().right - 30`),
      'a sidebar row with a filtered-out pin anchors the preview by that row');
    await run('document.activeElement.blur()');
    await moveTo('.live-response h1');
    await wait(`!${preview}`);
    const capture = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshots, 'live-response-map.png'), Buffer.from(capture.data, 'base64'));
    await run("smoke.state.liveMapPrimaryClosed = true");
    await wait("document.querySelectorAll('.live-response-pin').length === 2");
    assert.match(await run("document.querySelector('.live-response__roster').textContent"), /Other incident responder/);
    await moveTo('[data-map-point="sos-8"]');
    await wait(`${preview}?.textContent.includes('Fixture Faculty')`);
    await run("smoke.state.liveMapDenied = true");
    await wait("document.querySelector('.live-response__status').textContent === 'Map access ended'");
    assert.equal(await run("document.querySelectorAll('.live-response-pin').length"), 0, 'revoked access clears every marker');
    assert.equal(await run(`Boolean(${preview})`), false, 'revoked access clears the patient preview');
    console.log('Emergency Response Map checks passed.');
  } else if (process.argv.includes('--clinic-themes-only')) {
    await checkClinicThemes();
    console.log('Clinic theme checks passed. Screenshots: ' + screenshots);
  } else if (process.argv.includes('--qualifications-only')) {
    await verifyResponderQualifications(run,wait,async(width,height)=>{
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    },async name=>{
      const capture=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(screenshots,name+(process.argv.includes('--dark')?'-dark':'')+'.png'),Buffer.from(capture.data,'base64'));
    },async reduced=>{
      await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]});
    });
  } else {
  if (!process.argv.includes('--admin-only')) {
  await verifyResponderActions(run, wait);
  await verifyResponderHistory(run, wait, async name => {
    const capture = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshots, name + (process.argv.includes('--dark') ? '-dark' : '') + '.png'), Buffer.from(capture.data, 'base64'));
  }, async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  });
  assert.equal(await run("document.querySelector('.doctor-queue-ticket')?.textContent"), 'Q-01', 'active consultations retain their queue ticket');
  await checkClinicThemes();
  const sizeFilter = process.argv.find(value => value.startsWith('--size='))?.slice(7);
  for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720], [1024, 720]]
    .filter(([width, height]) => !sizeFilter || sizeFilter === `${width}x${height}`)) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    for (const panel of ['rx', 'stocked', 'outside', 'prn', 'custom', 'multi', 'clearance', 'other', 'encounter']) {
      if (panel === 'encounter') await run("smoke.click('Encounter', '[role=tab]')");
      else {
        await run("smoke.click('Documents', '[role=tab]')");
        await wait("!document.querySelector('#doctor-document-panel').hidden");
        const prescription = ['rx', 'stocked', 'outside', 'prn', 'custom', 'multi'].includes(panel);
        await run(`smoke.click('${prescription ? 'Prescription' : 'Clearance'}', '[role=tab]')`);
        await wait(`!document.querySelector('#doctor-document-${prescription ? 'rx' : 'clearance'}').hidden`);
        if (prescription) {
          await run(`smoke.fill(document.querySelector('#rx-fulfillment'), '${panel === 'stocked' ? 'clinic' : 'external'}')`);
          await run(`smoke.fill(document.querySelector('#rx-catalog'), '${panel === 'stocked' ? '1' : ''}')`);
          await run(`smoke.fill(document.querySelector('#rx-schedule'), '${panel === 'prn' ? 'prn' : panel === 'custom' ? 'custom' : 'fixed'}')`);
          await run(`smoke.fill(document.querySelector('#rx-quantity-unit'), '${panel === 'prn' || panel === 'custom' ? 'bottle' : panel === 'stocked' ? 'pcs' : 'tablet'}')`);
          if (panel === 'multi') {
            for (let index = await run("document.querySelectorAll('.rx-v2-item-strip button').length"); index < 20; index++) await run("document.querySelector('[aria-label=\"Add medicine\"]').click()");
          }
        }
        else await run(`smoke.fill(document.querySelector('#clearance-purpose'), '${panel === 'other' ? 'Other' : ''}')`);
      }
      await delay(300);
      const measurement = await run(`(() => {
        const workspace = document.querySelector('#desktop-workspace');
        const section = document.querySelector('${panel === 'encounter' ? '#doctor-encounter-panel' : '#doctor-document-' + (['rx', 'stocked', 'outside', 'prn', 'custom', 'multi'].includes(panel) ? 'rx' : 'clearance')}');
        const editor = section.querySelector('.rx-v2-content');
        const controls = [...section.querySelectorAll('input:not([hidden]), select, textarea, button')]
          .filter(element => element.getClientRects().length && !element.closest('.rx-v2-item-strip')
            && !(editor?.scrollHeight > editor?.clientHeight + 1 && editor.contains(element)));
        return {
          pageFits: document.documentElement.scrollHeight <= innerHeight + 1,
          workspaceFits: workspace.scrollHeight <= workspace.clientHeight + 1,
          panelFits: section.scrollHeight <= section.clientHeight + 1,
          fieldStyle: (() => { const field = section.querySelector('.rx-v2-field'); if (!field) return null;
            const style = getComputedStyle(field); return [style.fontSize, style.lineHeight, getComputedStyle(field.firstElementChild).fontSize, getComputedStyle(field.firstElementChild).lineHeight]; })(),
          controlsVisible: controls.every(element => {
            const bounds = element.getBoundingClientRect();
            return bounds.top >= 0 && bounds.bottom <= innerHeight + 1 && bounds.right <= innerWidth + 1;
          }),
          bounds: controls.map(element => ({ id: element.id || element.textContent.trim().slice(0, 28),
            bottom: Math.round(element.getBoundingClientRect().bottom) })),
        };
      })()`);
      console.log(width + 'x' + height + ' ' + panel + ': ' +
        (measurement.pageFits && measurement.workspaceFits && measurement.panelFits && measurement.controlsVisible ? 'fits' : JSON.stringify(measurement)));
      if (!process.argv.includes('--inspect')) {
        assert.equal(measurement.pageFits, true, 'document fits');
        assert.equal(measurement.workspaceFits, true, 'workspace fits without scrolling');
        assert.equal(measurement.panelFits, true, 'section contents fit their panel');
        assert.equal(measurement.controlsVisible, true, panel + ' controls and action are immediately visible');
      }
      const image = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(screenshots, `${width}-${height}-${panel}.png`), Buffer.from(image.data, 'base64'));
    }
  }
  await run("smoke.click('Documents', '[role=tab]')");
  await wait("!document.querySelector('#doctor-document-panel').hidden");
  await run("smoke.click('Prescription', '[role=tab]')");
  for (let count = await run("document.querySelectorAll('.rx-v2-item-strip button').length"); count > 1; count--) {
    await run("document.querySelector('[aria-label=\"Remove medicine\"]').click()");
  }
  for (const [field, value] of Object.entries({ 'rx-fulfillment': 'external', 'rx-catalog': '', 'rx-generic': 'Synthetic manual generic',
    'rx-strength': '10 mg', 'rx-form': 'Tablet', 'rx-dose': '1/2', 'rx-dose-unit': 'tablet', 'rx-route': 'Oral',
    'rx-schedule': 'fixed', 'rx-frequency': 'Fixture frequency', 'rx-duration': '3', 'rx-quantity': '1.5', 'rx-quantity-unit': 'tablet',
    'rx-instructions': 'Synthetic patient directions', 'rx-notes': 'Synthetic patient advice.\n'.repeat(60),
    'rx-validity': new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) })) {
    await run(`smoke.fill(document.getElementById(${JSON.stringify(field)}), ${JSON.stringify(value)})`);
  }
  await run("document.querySelector('.rx-v2-confirm input').click()");
  await run("smoke.click('Review prescription')");
  await wait("document.querySelector('dialog[open] .rx-v2-review')");
  await delay(300);
  assert.equal(await run("document.querySelector('.rx-v2-review').innerText.includes('1/2 tablet')"), true);
  const reviewGeometry = await run(`(() => {const body = document.querySelector('.rx-v2-review .dialog-body');
    const action = document.querySelector('.rx-v2-review .dialog-footer').getBoundingClientRect();
    return { height: body.clientHeight, content: body.scrollHeight, footer: action.bottom, viewport: innerHeight }; })()`);
  assert.equal(reviewGeometry.content > reviewGeometry.height && reviewGeometry.footer <= reviewGeometry.viewport, true,
    'review list scrolls with actions visible: ' + JSON.stringify(reviewGeometry));
  await run("smoke.click('Return to form')");
  assert.equal(await run("document.querySelector('#rx-dose').value"), '1/2');
  await run("smoke.click('Review prescription')");
  await wait("document.querySelector('dialog[open] .rx-v2-review')");
  assert.equal(await run("[...document.querySelectorAll('.rx-v2-review input[type=checkbox]')].every(field => !field.checked)"), true);
  for (let index = 0; index < 2; index++) await run(`document.querySelectorAll('.rx-v2-review input[type=checkbox]')[${index}].click()`);
  await run("smoke.click('Confirm and issue prescription')");
  await wait("document.querySelector('.rx-v2-review')?.innerText.includes('Retry issuance')");
  assert.equal(await run("[...document.querySelectorAll('.rx-v2-review button')].find(button => button.textContent.includes('Return to form')).disabled"), true);
  await run("smoke.click('Retry issuance')");
  await wait("document.querySelector('.rx-v2-feedback')?.innerText.includes('#423')");
  assert.equal(await run("smoke.state.rxSubmissions[0] === smoke.state.rxSubmissions[1]"), true, 'uncertain issuance retries the exact body and UUID');
  console.log('Review, draft preservation, acknowledgements and idempotent retry UI checks passed.');
  await run(`smoke.click('Encounter', '[role=tab]');
    smoke.fill(document.querySelector('#encounter-notes'), 'Long synthetic clinical note.\\n'.repeat(100));`);
  assert.equal(await run(`(() => { const field = document.querySelector('#encounter-notes');
    field.scrollTop = 100; return field.scrollHeight > field.clientHeight && field.scrollTop > 0; })()`), true,
  'long clinical notes scroll inside their field');
  await run(`smoke.role('DENTIST')`);
  await wait("document.querySelector('#doctor-tab-dental')");
  await run("smoke.click('Dental chart', '[role=tab]')");
  await wait("!document.querySelector('#doctor-dental-panel').hidden");
  await delay(300);
  assert.equal(await run(`(() => {
    const workspace = document.querySelector('#desktop-workspace');
    const dental = document.querySelector('#doctor-dental-panel');
    const bounds = dental.getBoundingClientRect();
    return workspace.scrollHeight <= workspace.clientHeight + 1 && bounds.bottom <= innerHeight + 1
      && bounds.height > workspace.clientHeight * 0.65;
  })()`), true, 'Dentist chart stays within the fixed workspace');
  const dentalImage = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(screenshots, 'dentist-chart.png'), Buffer.from(dentalImage.data, 'base64'));
  await run(`const list = document.querySelector('.doctor-queue-grid');
    for (let i = 0; i < 30; i++) list.append(list.firstElementChild.cloneNode(true));
    list.scrollTop = 150;`);
  const scrollState = await run(`(() => {
    const list = document.querySelector('.doctor-queue-grid');
    list.scrollTop = 150;
    return { listTop: list.scrollTop, listHeight: list.clientHeight, listContent: list.scrollHeight,
      workspaceTop: document.querySelector('#desktop-workspace').scrollTop,
      rosterHeight: document.querySelector('.doctor-roster').clientHeight,
      patientHeight: document.querySelector('.doctor-patient-card').clientHeight };
  })()`);
  assert.equal(scrollState.listTop > 0 && scrollState.workspaceTop === 0, true,
    'patient list scrolls without moving the workspace: ' + JSON.stringify(scrollState));
  // Read-only History uses the existing issuer endpoints, with explicit visit links.
  await run(`smoke.historyCalls = []; smoke.historyFail = false; smoke.historyHold = false;
    const originalFetch = window.fetch;
    window.fetch = async (input, options = {}) => {
      const url = new URL(input.url || input, location.href);
      if (url.pathname.endsWith('/appointments/today') && url.searchParams.get('filter') === 'history') {
        return Response.json([10, 11, 12].map(appointment_id => ({ appointment_id, patient_id: 5,
          first_name: 'Synthetic', last_name: 'History ' + appointment_id, status: 'completed', queue_ticket: 'Q-01',
          appointment_type: 'Medical', date_time: new Date().toISOString(), time_slot: '09:00 AM' })));
      }
      if (url.pathname.endsWith('/prescriptions/patient/5') || url.pathname.endsWith('/clearances/patient/5')) {
        smoke.historyCalls.push([url.pathname, options.method || 'GET']);
        if (smoke.historyHold) return new Promise(resolve => { smoke.releaseHistory = resolve; });
        if (smoke.historyFail) return Response.json({ error: 'Fixture history unavailable' }, { status: 503 });
        if (url.pathname.includes('/prescriptions/')) return Response.json([
          { prescription_id: 501, appointment_id: 10, issued_at: '2026-11-10', status: 'active',
            notes: 'Selected visit advice', pdfAvailable: false, items: [{ item_id: 1, medicine_name: 'Selected visit medicine',
              instructions: 'Selected visit directions' }] },
          { prescription_id: 502, appointment_id: 11, issued_at: '2026-11-11', status: 'cancelled',
            notes: 'Different visit advice', items: [] },
          { prescription_id: 503, appointment_id: null, issued_at: '2026-11-09', status: 'expired',
            notes: 'Unlinked legacy advice', items: [] },
        ]);
        return Response.json([{ clearance_id: 601, appointment_id: 10, issued_at: '2026-11-10',
          expires_at: '2099-11-10', status: 'approved', purpose: 'Selected visit clearance', remarks: 'Selected fitness statement' }]);
      }
      return originalFetch(input, options);
    };
    smoke.click('History', '.sb-item');`);
  await wait("document.querySelector('#doctor-document-rx')?.innerText.includes('Selected visit directions')");
  assert.equal(await run("document.querySelector('#doctor-document-title').textContent.trim()"), 'Issued documents');
  assert.equal(await run("document.querySelectorAll('.doctor-roster .doctor-queue-ticket').length"), 0, 'completed History records hide retained queue tickets');
  assert.equal(await run("smoke.historyCalls.some(([path]) => path.includes('/clearances/'))"), false, 'hidden clearance tab is lazy');
  assert.equal(await run("!!document.querySelector('#rx-instructions, #clearance-purpose')"), false, 'archived visits mount no issuance fields');
  assert.equal(await run("document.querySelector('#doctor-document-rx').innerText.includes('Different visit advice')"), false, 'another visit is excluded');
  await run("document.querySelector('#doctor-document-rx details').open = true");
  assert.equal(await run("document.querySelector('#doctor-document-rx').innerText.includes('Unlinked legacy advice')"), true);
  await run("smoke.click('View / print PDF')");
  // The fixture returns JSON rather than a PDF, but exercises the authenticated preview path.
  await wait("document.querySelector('dialog[open] iframe[title=\"prescription-501.pdf\"]')");
  await run("smoke.click('Close', 'dialog[open] button')");
  await run("smoke.click('Clearance', '[role=tab]')");
  await wait("document.querySelector('#doctor-document-clearance')?.innerText.includes('Selected fitness statement')");
  await run("smoke.click('History 12', '.doctor-queue-item')");
  await wait("document.querySelector('#doctor-document-clearance')?.innerText.includes('No clearance issued for this consultation.')");
  await run("smoke.historyFail = true; smoke.click('Prescription', '[role=tab]')");
  await wait("document.querySelector('#doctor-document-rx')?.innerText.includes('Fixture history unavailable')");
  assert.equal(await run("document.querySelector('#doctor-document-rx').innerText.includes('No prescription issued')"), false, 'failed reads do not claim an empty visit');
  await run("smoke.historyFail = false; smoke.click('Retry loading documents')");
  await wait("document.querySelector('#doctor-document-rx')?.innerText.includes('No prescription issued for this consultation.')");
  await run("smoke.historyHold = true; smoke.click('History 10', '.doctor-queue-item')");
  await wait("typeof smoke.releaseHistory === 'function'");
  await run("smoke.historyHold = false; smoke.click('History 11', '.doctor-queue-item')");
  await wait("document.querySelector('#doctor-document-rx')?.innerText.includes('Different visit advice')");
  await run("smoke.releaseHistory(Response.json([{ prescription_id: 999, appointment_id: 10, notes: 'Stale visit response', items: [] }]))");
  await delay(100);
  assert.equal(await run("document.querySelector('#doctor-document-rx').innerText.includes('Stale visit response')"), false, 'stale responses cannot replace the selected visit');
  assert.equal(await run("smoke.historyCalls.every(([, method]) => method === 'GET')"), true);
  const historyImage = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(screenshots, 'consultation-documents.png'), Buffer.from(historyImage.data, 'base64'));
  console.log('Consultation document scoping, legacy access, preview, lazy reads, empty/error/retry and stale-response checks passed.');
  // Starting a checked-in visit refreshes the active queue while its editor stays open.
  await run(`const fetchBeforeStart = window.fetch;
    smoke.visitStarted = false;
    window.fetch = async (input, options = {}) => {
      const url = new URL(input.url || input, location.href);
      if (url.pathname.endsWith('/appointments/15/status') && options.method === 'PATCH') {
        smoke.visitStarted = true;
        return Response.json({});
      }
      if (url.pathname.endsWith('/appointments/today') && url.searchParams.get('filter') === 'active') {
        return Response.json([{ appointment_id: 15, patient_id: 5, first_name: 'Synthetic',
          last_name: smoke.visitStarted ? 'Refreshed' : 'CheckedIn', status: smoke.visitStarted ? 'serving' : 'checked_in',
          appointment_type: 'Medical', time_slot: '09:00 AM', date_time: new Date().toISOString() }]);
      }
      return fetchBeforeStart(input, options);
    };
    smoke.click('Queue', '.sb-item');`);
  await wait("document.querySelector('.doctor-patient-card')?.textContent.includes('CheckedIn')");
  await run("document.querySelector('#doctor-tab-encounter').click()");
  await wait("document.querySelector('#encounter-diagnosis')?.getClientRects().length");
  await run("smoke.fill(document.querySelector('#encounter-diagnosis'), 'Unsaved diagnosis'); smoke.click('Begin consultation')");
  await wait("document.querySelector('.doctor-patient-card')?.textContent.includes('Refreshed')");
  assert.equal(await run("document.querySelector('#encounter-diagnosis').value"), 'Unsaved diagnosis',
    'refreshing the selected visit preserves the encounter draft');
  await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
  await delay(300);
  assert.equal(await run("getComputedStyle(document.querySelector('.app-main')).overflowY === 'auto'"), true,
    'narrow or zoomed windows retain an accessible scrolling fallback');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1032, deviceScaleFactor: 1, mobile: false });
  await run(`
    const days = [{ date: '2026-11-19', label: '19 Nov', count: 4 }, { date: '2026-11-20', label: '20 Nov', count: 2 }];
    smoke.state.analytics = {
      ...smoke.state.analytics,
      scopes: [...smoke.state.analytics.scopes, 'ANALYTICS_OPERATIONS'],
      operations: {
        totalConsultations: 6, totalStudents: 20, emergencyMetrics: { active: 1, avgResponseSeconds: 30, timedClosures: 2 },
        timeSeries: days, emergencyTimeSeries: days, deptBreakdown: [],
      },
      headcount: {
        roleDistribution: ['Student', 'Faculty', 'Support staff', 'Nurse', 'Physician', 'Responder', 'Dentist', 'Admin']
          .map((role, index) => ({ role_code: role, role_name: role, count: 20 - index })),
      },
    };
    smoke.role('ADMIN');
  `);
  const roleTable = '.an-panel:has(.an-bars) .an-values';
  await wait("[...document.querySelectorAll('.sb-item')].some(item => item.textContent.includes('Health analytics'))");
  await run("smoke.click('Health analytics', '.sb-item')");
  await wait(`document.querySelector('${roleTable} summary') && !document.querySelector('#desktop-workspace').getAnimations({ subtree: true }).length`);
  await run("smoke.click('Export', '.an-controls button')");
  await wait("document.querySelector('.an-export-dialog[open]')");
  const exportOptions = await run(`[...document.querySelectorAll('.an-export-dialog select')]
    .map(select => [...select.options].map(option => option.textContent))`);
  assert.deepEqual(exportOptions, [
    ['All categories', 'Clinic Operations', 'Campus Headcount'],
    ['Custom date range', 'Default reporting periods', 'By day', 'By month', 'By year'],
  ]);
  await run(`const exportDialog = document.querySelector('.an-export-dialog');
    const [category] = exportDialog.querySelectorAll('select');
    const startDate = exportDialog.querySelector('[name=startDate]');
    const endDate = exportDialog.querySelector('[name=endDate]');
    smoke.fill(category, 'operations');
    smoke.fill(startDate, '2026-12-28');
    smoke.fill(endDate, '2026-12-27');`);
  await wait("exportDialog.querySelector('.dialog-error')?.textContent.includes('End date must be on or after the start date.')");
  assert.equal(await run("Array.from(exportDialog.querySelectorAll('[type=submit]')).every(button => button.disabled)"), true);
  await run(`smoke.fill(endDate, '2027-01-06');
    const fetchBeforeExport = window.fetch;
    window.fetch = async (input, options) => {
      const url = new URL(input.url ?? input, location.href);
      if (!url.pathname.includes('/analytics/export/')) return fetchBeforeExport(input, options);
      window.fetch = fetchBeforeExport;
      smoke.requestedReport = url.pathname + url.search;
      return Response.json({ error: 'Fixture download failure' }, { status: 500 });
    };`);
  await wait("exportDialog.querySelector('[value=pdf]:enabled')");
  await run("smoke.click('Download PDF', '.an-export-dialog button')");
  await wait("smoke.requestedReport && document.querySelector('.an-freshness').textContent.includes('Could not prepare the report')");
  assert.equal(await run('smoke.requestedReport'), '/api/analytics/export/pdf?category=operations&period=2026-12-28..2027-01-06');
  assert.equal(await run("document.activeElement === document.querySelector('.an-controls button[aria-haspopup=dialog]')"), true);
  await run(`smoke.click('View data', '${roleTable} summary')`);
  await wait(`document.querySelector('${roleTable}[open] tbody tr:last-child')`);
  const analyticsScroll = await run(`(() => {
    const page = document.scrollingElement;
    const workspace = document.querySelector('.app-main');
    const lastRow = document.querySelector('${roleTable}[open] tbody tr:last-child');
    window.scrollTo(0, page.scrollHeight);
    workspace.scrollTop = workspace.scrollHeight;
    return {
      documentFits: page.scrollHeight <= innerHeight + 1 && window.scrollY === 0,
      workspaceScrolls: workspace.scrollTop > 0,
      lastRowVisible: lastRow.getBoundingClientRect().bottom <= workspace.getBoundingClientRect().bottom + 1,
      rootOverflow: page.scrollHeight - innerHeight,
    };
  })()`);
  assert.deepEqual(analyticsScroll, {
    documentFits: true, workspaceScrolls: true, lastRowVisible: true, rootOverflow: 0,
  }, 'expanded analytics table scrolls inside the console');

  }
  if (process.argv.includes('--admin-only')) {
    await run(`(() => { document.documentElement.dataset.titlebar = 'overlay';
      const title = document.createElement('header'); title.className = 'app-titlebar';
      document.querySelector('#root').prepend(title); smoke.role('ADMIN'); })()`);
    await wait("document.querySelector('.tb-role-select').value === 'ADMIN'");
    await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1032, deviceScaleFactor: 1, mobile: false });
  }
  await wait("[...document.querySelectorAll('.sb-item')].some(item => item.textContent.includes('Server Policy'))");
  await run("smoke.click('Server Policy', '.sb-item')");
  const emailForm = 'form[aria-labelledby="appointment-email-test-heading"]';
  await wait(`document.querySelector(${JSON.stringify(`${emailForm} input[type=email]`)}) && document.getElementById('appointment-reminder-0')`);
  assert.equal(await run(`document.querySelector(${JSON.stringify(emailForm)}).textContent.includes('saved@example.invalid') ||
    !!document.querySelector(${JSON.stringify(`${emailForm} input[type=checkbox]`)})`), false, 'saved recipients are hidden');
  await run("smoke.click('Add reminder')");
  await wait("document.getElementById('appointment-reminder-1')");
  await run("smoke.fill(document.getElementById('appointment-reminder-1'), '120'); smoke.click('Preview changes')");
  await wait("document.querySelector('[aria-label=\"Policy change preview\"]')?.textContent.includes('24 hours, 2 hours')");
  assert.deepEqual(await run(`JSON.parse(smoke.calls.findLast(([path]) => path.endsWith('/server-policy/preview'))[2]).overrides`),
    { appointmentReminderLeadMinutes: [1440, 120] });
  await run(`(() => {
    const form = document.querySelector(${JSON.stringify(emailForm)});
    smoke.fill(form.querySelector('select'), 'reminder');
    smoke.fill(form.querySelector('input[type=email]'), 'Manual@example.invalid');
  })()`);
  await run(`smoke.click('Send test email', ${JSON.stringify(`${emailForm} button`)})`);
  await wait('smoke.state.finishEmailTest');
  assert.equal(await run(`document.querySelector(${JSON.stringify(`${emailForm} button`)}).disabled`), true);
  assert.deepEqual(await run(`JSON.parse(smoke.calls.findLast(([path, method]) => path.endsWith('/email-test') && method === 'POST')[2])`),
    { template: 'reminder', recipients: ['manual@example.invalid'] });
  await run('smoke.state.finishEmailTest(); smoke.state.finishEmailTest = null');
  await wait("document.querySelector('[aria-label=\"Test email results\"]')?.textContent.includes('Accepted by SMTP')");
  assert.match(await run("document.querySelector('[aria-label=\"Test email results\"]').textContent"), /Accepted by SMTP.*manual@example\.invalid/);
  await run(`smoke.fill(document.querySelector(${JSON.stringify(`${emailForm} input[type=email]`)}), 'failure@example.invalid');
    smoke.click('Send test email', ${JSON.stringify(`${emailForm} button`)});`);
  await wait('smoke.state.finishEmailTest');
  await run('smoke.state.finishEmailTest()');
  await wait("document.querySelector('[aria-label=\"Test email results\"]')?.textContent.includes('Send failed')");
  assert.match(await run("document.querySelector('[aria-label=\"Test email results\"]').textContent"), /Send failed.*failure@example\.invalid/);
  const checkAdminScroll = async (region, controls) => {
    const scrollRegion = `[aria-label="${region}"]`;
    await wait(`document.querySelector('${scrollRegion}')?.scrollHeight > document.querySelector('${scrollRegion}')?.clientHeight &&
      !document.querySelector('#desktop-workspace').getAnimations({ subtree: true }).length`);
    const result = await run(`(() => {
      const pane = document.querySelector('${scrollRegion}');
      const main = document.querySelector('.app-main');
      const header = main.querySelector('.tb').getBoundingClientRect();
      const bounds = pane.getBoundingClientRect();
      const controls = [...document.querySelectorAll('${controls}')];
      pane.scrollTop = pane.scrollHeight;
      main.scrollTop = main.scrollHeight;
      return {
        pageFits: document.documentElement.scrollHeight <= innerHeight + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
        workspaceOverflow: main.scrollHeight - main.clientHeight,
        workspaceScroll: main.scrollTop,
        paneFits: bounds.height >= 64 && bounds.top >= header.bottom && bounds.bottom <= innerHeight,
        controlsVisible: controls.length > 0 && controls.every(control => {
          const rect = control.getBoundingClientRect();
          return rect.top >= header.bottom && rect.bottom <= innerHeight;
        }),
        paneScrolls: pane.scrollTop > 0,
      };
    })()`);
    assert.deepEqual(result, {
      pageFits: true, workspaceOverflow: 0, workspaceScroll: 0, paneFits: true, controlsVisible: true, paneScrolls: true,
    }, region + ' scrolls without moving page controls');
  };

  await run("smoke.click('Database Studio', '.sb-item')");
  await wait("document.querySelector('.db-records-table tbody td')");
  const databaseControls = '.vd-page-head, .my-toolbar, .db-pagination, .db-studio-note';
  await checkAdminScroll('System tables', databaseControls);
  await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 720, deviceScaleFactor: 1, mobile: false });
  await checkAdminScroll('USERS records', databaseControls);
  assert.equal(await run(`(() => {
    const table = document.querySelector('.db-records-table');
    table.scrollLeft = table.scrollWidth;
    return table.scrollLeft > 0;
  })()`), true, 'wide Database Studio tables scroll horizontally inside their panel');
  await run("smoke.click('Next', '.db-pagination button')");
  await wait("document.querySelector('.db-records-table td:nth-child(2)')?.textContent === 'Fixture record 16'");
  assert.equal(await run(`(() => {
    const table = document.querySelector('.db-records-table');
    return table.scrollTop === 0 && table.scrollLeft === 0;
  })()`), true, 'pagination opens the next set of records at the top of the table');
  await run("document.querySelector('.db-table-list').scrollTop = 0");
  const databaseImage = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(screenshots, 'database-studio.png'), Buffer.from(databaseImage.data, 'base64'));

  await run("smoke.click('Import accounts', '.db-studio button')");
  await wait("document.querySelector('dialog[open] .account-import')");
  const commonImportColumns = ['first_name', 'last_name', 'email', 'phone', 'role_code', 'is_active'];
  const patientColumns = ['blood_type', 'height', 'weight', 'allergies', 'chronic_conditions', 'sex',
    'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone'];
  const patientRoles = ['STUDENT', 'FACULTY', 'NON_TEACHING'];
  const assertImportTemplate = async (roleSuffix, profileColumns) => {
    const download = await run(`(async () => {
      const createObjectURL = URL.createObjectURL;
      const click = HTMLAnchorElement.prototype.click;
      let text;
      let name;
      try {
        URL.createObjectURL = blob => {
          text = blob.text();
          return createObjectURL.call(URL, blob);
        };
        HTMLAnchorElement.prototype.click = function () { name = this.download; };
        smoke.click('Download CSV template', 'dialog button');
        return { name, csv: await text };
      } finally {
        URL.createObjectURL = createObjectURL;
        HTMLAnchorElement.prototype.click = click;
      }
    })()`);
    assert.equal(download.name, 'healthlink-account-template' + (roleSuffix ? '-' + roleSuffix : '') + '.csv');
    const { rows } = readAccountImport(Buffer.from(download.csv), '{}');
    const expectedRoles = roleSuffix
      ? [roleSuffix.toUpperCase().replaceAll('-', '_')]
      : ['STUDENT', 'FACULTY', 'NON_TEACHING', 'NURSE', 'DOCTOR', 'DENTIST', 'EMERGENCY_RESPONDER', 'ADMIN'];
    const includesMedicalColumns = expectedRoles.some(role => patientRoles.includes(role));
    assert.deepEqual(download.csv.split('\r\n')[0].split(','), [
      ...commonImportColumns, ...profileColumns, ...(includesMedicalColumns ? patientColumns : []),
    ]);
    assert.deepEqual(rows.map(row => row.account.role_code), expectedRoles);
    assert.ok(rows.every(row => row.errors.length === 0 && !row.account.is_active && row.account.email.endsWith('@example.invalid')));
    for (const row of rows) {
      if (patientRoles.includes(row.account.role_code)) {
        assert.equal(row.healthProfile.blood_type, 'O+');
        assert.equal(row.healthProfile.height, 165);
        assert.equal(row.healthProfile.weight, 60);
      } else {
        assert.equal(row.healthProfile, null);
      }
    }
  };
  const visibleImportFields = `Array.from(document.querySelectorAll('.account-import-defaults input'))
    .filter(input => input.getClientRects().length > 0).map(input => input.name)`;
  assert.deepEqual(await run(visibleImportFields), [], 'mixed-role defaults start collapsed');
  await run("document.querySelector('.account-import-mixed-defaults summary').click()");
  assert.deepEqual(await run(visibleImportFields), ['course', 'year_level', 'department', 'position', 'specialty']);
  await run("smoke.fill(document.querySelector('.account-import select[name=role_code]'), 'FACULTY')");
  assert.deepEqual(await run(visibleImportFields), ['department', 'position']);
  await assertImportTemplate('faculty', ['faculty_no', 'department', 'position']);
  await run("smoke.fill(document.querySelector('.account-import input[name=department]'), 'Fixture faculty department')");
  await run("smoke.fill(document.querySelector('.account-import select[name=role_code]'), 'NON_TEACHING')");
  assert.deepEqual(await run(visibleImportFields), ['department', 'position']);
  await assertImportTemplate('non-teaching', ['employee_no', 'department', 'position']);
  await run("smoke.fill(document.querySelector('.account-import select[name=role_code]'), 'DOCTOR')");
  assert.deepEqual(await run(visibleImportFields), ['department', 'specialty']);
  await assertImportTemplate('doctor', ['license_no', 'specialty', 'department']);
  await run("smoke.fill(document.querySelector('.account-import select[name=role_code]'), '')");
  await assertImportTemplate('', [
    'student_no', 'course', 'year_level', 'faculty_no', 'employee_no', 'license_no', 'admin_no', 'specialty', 'department', 'position',
  ]);
  await run("smoke.fill(document.querySelector('.account-import select[name=role_code]'), 'STUDENT')");
  assert.deepEqual(await run(visibleImportFields), ['course', 'year_level']);
  await assertImportTemplate('student', ['student_no', 'course', 'year_level']);
  await run("smoke.fill(document.querySelector('.account-import input[name=course]'), 'Computing')");
  const selectImportCsv = withErrors => run(`(() => {
    const input = document.querySelector('.account-import input[type=file]');
    const data = new DataTransfer();
    const healthProfiles = { 0: 'O+,165.25,62.5,Fixture allergy', 1: 'A+,170,70,', 50: 'AB-,175,75,' };
    const rows = Array.from({ length: 101 }, (_, index) => {
      const firstName = ${withErrors} && index % 2 === 0 ? '' : 'Import';
      return firstName + ',Fixture,import-fixture-' + (index + 1) + '@example.invalid,STUDENT,' +
        String(index + 1).padStart(4, '0') + ',' + (healthProfiles[index] ?? ',,,');
    });
    const file = ['first_name,last_name,email,role_code,student_no,blood_type,height,weight,allergies', ...rows].join('\\r\\n');
    data.items.add(new File([file], 'accounts.csv', { type: 'text/csv' }));
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const errorsOnlyCheckbox = "document.querySelector('.account-import-preview-actions input[type=checkbox]')";
  const previewLines = "Array.from(document.querySelectorAll('.account-import-preview tbody tr'), row => Number(row.cells[0].textContent))";
  await selectImportCsv(true);
  await run("smoke.click('Preview import', 'dialog button')");
  await wait("document.querySelector('.account-import-preview-toolbar [role=status]')?.textContent.includes('51 with errors')");
  await run("smoke.click('Next rows', 'dialog button')");
  await wait("document.querySelector('.account-import-preview')?.textContent.includes('0051')");
  await run(errorsOnlyCheckbox + '.click()');
  assert.deepEqual(await run(previewLines), Array.from({ length: 50 }, (_, index) => 2 + index * 2));
  assert.equal(await run("document.querySelector('.account-import-pagination span').textContent"), 'Rows 1–50 of 51');
  assert.equal(await run("Array.from(document.querySelectorAll('.account-import-preview tbody tr')).every(row => row.cells[4].textContent === 'First name is required.')"), true);
  await run("smoke.click('Next rows', 'dialog button')");
  assert.deepEqual(await run(previewLines), [102]);
  assert.equal(await run("document.querySelector('.account-import-pagination button:last-child').disabled"), true);
  await run(errorsOnlyCheckbox + '.click()');
  assert.deepEqual(await run(previewLines), Array.from({ length: 50 }, (_, index) => 2 + index));
  assert.equal(await run("Array.from(document.querySelectorAll('.account-import .dialog-footer button')).some(button => button.textContent.startsWith('Create'))"), false);

  await run(errorsOnlyCheckbox + '.click()');
  await selectImportCsv(false);
  await run("smoke.click('Preview import', 'dialog button')");
  await wait("document.querySelector('.account-import-preview')?.textContent.includes('0007')");
  assert.equal(await run(errorsOnlyCheckbox + '.checked'), false);
  assert.equal(await run("document.querySelectorAll('.account-import-health-preview').length"), 2);
  const openHealthProfiles = "document.querySelectorAll('.account-import-health-preview[open]').length";
  assert.equal(await run(openHealthProfiles), 0);
  await run("smoke.click('Expand all', '.account-import-preview-toolbar button')");
  assert.equal(await run(openHealthProfiles), 2);
  assert.deepEqual(await run(`Array.from(document.querySelector('.account-import-health-preview[open]').querySelectorAll('dl > div'),
    field => [field.querySelector('dt').textContent, field.querySelector('dd').textContent])`), [
    ['Blood type', 'O+'], ['Height (cm)', '165.25'], ['Weight (kg)', '62.5'], ['Allergies', 'Fixture allergy'],
  ]);
  for (const [width, height] of [[1920, 1032], [1280, 720], [1024, 720], [390, 480]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const layout = await run(`(() => {
      const dialog = document.querySelector('.account-import-dialog[open]');
      const body = dialog.querySelector('.account-import-body');
      const preview = dialog.querySelector('.account-import-preview');
      const header = dialog.querySelector('.dialog-header');
      const footer = dialog.querySelector('.dialog-footer');
      const titlebarHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-h'));
      const bounds = dialog.getBoundingClientRect();
      const headerTop = header.getBoundingClientRect().top;
      const footerTop = footer.getBoundingClientRect().top;
      body.scrollTop = body.scrollHeight;
      preview.scrollIntoView({ block: 'nearest' });
      preview.scrollTop = preview.scrollHeight;
      const bodyBounds = body.getBoundingClientRect();
      const previewBounds = preview.getBoundingClientRect();
      const actionsFit = [...footer.querySelectorAll('button')].every(button => {
        const rect = button.getBoundingClientRect();
        return rect.left >= bounds.left && rect.right <= bounds.right && rect.bottom <= bounds.bottom;
      });
      const result = {
        dialogFits: bounds.left >= 8 && bounds.right <= innerWidth - 8 && bounds.top >= titlebarHeight + 8 &&
          bounds.bottom <= innerHeight - 8 && dialog.scrollWidth <= dialog.clientWidth,
        bodyFits: body.scrollWidth <= body.clientWidth,
        actionsFit,
        chromeStaysVisible: header.getBoundingClientRect().top === headerTop && headerTop >= bounds.top &&
          footer.getBoundingClientRect().top === footerTop && footer.getBoundingClientRect().bottom <= bounds.bottom,
        rowsScroll: preview.scrollTop > 0,
        scrollsHorizontally: preview.scrollWidth > preview.clientWidth,
        previewFitsAfterScrolling: previewBounds.top >= bodyBounds.top - 1 && previewBounds.bottom <= bodyBounds.bottom + 1,
        stickyHeading: Math.abs(preview.querySelector('thead').getBoundingClientRect().top - previewBounds.top) <= 2,
        dialogWidth: bounds.width,
        previewHeight: preview.clientHeight,
      };
      preview.scrollTop = 0;
      return result;
    })()`);
    const { dialogWidth, previewHeight, ...checks } = layout;
    assert.deepEqual(checks, {
      dialogFits: true, bodyFits: true, actionsFit: true, chromeStaysVisible: true, rowsScroll: true,
      scrollsHorizontally: width < 600, previewFitsAfterScrolling: true, stickyHeading: true,
    }, 'Account import layout at ' + width + '×' + height);
    assert.ok(dialogWidth >= (width === 1920 ? 1300 : width - 50), 'Account import fills the available width');
    assert.ok(previewHeight >= (width === 1920 ? 500 : width < 600 ? 160 : 330), 'CSV preview scales with the window height');
    const image = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshots, 'account-import-' + width + '.png'), Buffer.from(image.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 720, deviceScaleFactor: 1, mobile: false });
  await run("document.querySelector('.account-import-health-preview summary').click()");
  assert.equal(await run(openHealthProfiles), 1);
  await run("smoke.click('Expand all', '.account-import-preview-toolbar button')");
  assert.equal(await run(openHealthProfiles), 2);
  assert.equal(await run("document.querySelectorAll('.account-import-preview tbody tr').length"), 50);
  await run("smoke.click('Next rows', 'dialog button')");
  await wait("document.querySelector('.account-import-preview')?.textContent.includes('0051')");
  assert.equal(await run(openHealthProfiles), 1);
  await run("smoke.click('Collapse all', '.account-import-preview-toolbar button')");
  assert.equal(await run(openHealthProfiles), 0);
  await run("smoke.click('Previous rows', 'dialog button')");
  assert.equal(await run(openHealthProfiles), 0);
  await run("smoke.click('Next rows', 'dialog button')");
  await run("smoke.click('Next rows', 'dialog button')");
  await wait("document.querySelector('.account-import-preview')?.textContent.includes('0101')");
  await run(errorsOnlyCheckbox + '.click()');
  await wait("document.querySelector('.account-import-preview')?.textContent.includes('No rows with errors.')");
  assert.equal(await run("document.querySelector('.account-import-pagination')"), null);
  await run("smoke.click('Create 101 accounts', 'dialog button')");
  await wait("document.querySelector('dialog[open] .account-import [role=status]')?.textContent.includes('101 accounts created.')");
  assert.equal(await run("Array.from(document.querySelectorAll('dialog[open] button')).some(button => button.textContent === 'Download initial passwords')"), true);
  await run("smoke.click('Done', 'dialog button')");

  await run("smoke.click('Import history', '.db-studio button')");
  const importHistory = 'dialog[aria-label="Import history"]';
  const undoConfirmation = 'dialog[aria-label="Undo import"]';
  await wait(`document.querySelector('${importHistory} tbody')?.textContent.includes('fixture-roster.csv')`);
  await run(`smoke.click('Undo import', '${importHistory} button')`);
  await wait(`document.querySelector('${undoConfirmation}')?.textContent.includes('101 accounts')`);
  await run(`smoke.click('Cancel', '${undoConfirmation} button')`);
  await wait(`!document.querySelector('${undoConfirmation}') && document.querySelector('${importHistory} tbody button')`);
  await run(`smoke.click('Undo import', '${importHistory} button')`);
  await run(`smoke.click('Undo import', '${undoConfirmation} button')`);
  await wait(`document.querySelector('${importHistory} tbody')?.textContent.includes('Undone')`);
  await run(`smoke.click('Close', '${importHistory} button')`);

  await run("smoke.click('Users & roles', '.sb-item')");
  await verifyAccountLayout(run, wait, async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }, async name => {
    const capture = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshots, name + (process.argv.includes('--dark') ? '-dark' : '') + '.png'), Buffer.from(capture.data, 'base64'));
  }, checkAdminScroll);
  await run("smoke.click('Users & roles', '.sb-item')");
  await verifyRoundedSelects(run, wait, send, async name => {
    const capture = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshots, name + (process.argv.includes('--dark') ? '-dark' : '') + '.png'), Buffer.from(capture.data, 'base64'));
  });
  await run("smoke.click('Privacy & audit', '.sb-item')");
  await checkAdminScroll('PHI access records', '.vd-subtabs');
  await run("smoke.click('SHA-256 mutation ledger', '[role=tab]')");
  await checkAdminScroll('Mutation audit records', '.vd-subtabs');
  await run("smoke.click('EXPORT')");
  await wait("document.querySelector('[aria-label=\"Mutation audit records\"] tbody')?.textContent.includes('2024-02 · CSV · 207 rows')");
  await wait("document.querySelector('[aria-label=\"Mutation audit records\"] tbody')?.textContent.includes('2024-02 · ZIP · 207 PDFs')");
  await wait("document.querySelector('[aria-label=\"Mutation audit records\"] tbody')?.textContent.includes('2024-02 · Export All · 207 reports')");
  await run("smoke.click('Incident Records', '.sb-item')");
  await checkAdminScroll('Incident report list', '.incident-records input');
  assert.equal(await run(`(() => {
    const list = document.querySelector('[aria-label="Incident report list"]');
    return list.textContent.includes('Fixture treatment') && list.scrollWidth === list.clientWidth;
  })()`), true, 'long incident text stays within the list width');
  await verifyIncidentExports(run, wait, temporary);
  console.log('Database Studio and admin record panes scroll within the workspace.');
  console.log((process.argv.includes('--inspect') ? 'Compact clinic inspection completed. Screenshots: ' : 'Compact clinic layout checks passed. Screenshots: ') + screenshots);
  }
} finally {
  socket?.close();
  if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill(); await exited; }
  // Only the isolated directory returned by mkdtemp is removed.
  assert.ok(resolve(temporary).startsWith(resolve(tmpdir()) + '\\'));
  await rm(temporary, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
