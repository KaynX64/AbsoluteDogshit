import assert from 'node:assert/strict';

// Runs inside the existing hidden Electron fixture, with no live server or account.
export async function verifyResponderActions(run, wait) {
  await run(`(() => {
    smoke.originalResponderFetch = window.fetch;
    smoke.responderChanges = [];
    smoke.responderAlert = {
      alert_id: 91, user_id: 5, first_name: 'Fixture', last_name: 'Responder SOS',
      status: 'triggered', created_at: new Date().toISOString(), phone: '0000000000',
      latitude: 16, longitude: 120, formattedAddress: 'Synthetic campus gate',
      notes: 'Fixture notes',
      blood_type: 'O+', allergies: 'Synthetic allergy', medicalDetailsRedacted: false,
    };
    window.fetch = async (input, options = {}) => {
      const path = new URL(input.url || input, location.href).pathname;
      if (path.endsWith('/emergency/active')) {
        if (!smoke.state.responderTier) return Response.json({}, { status: 403 });
        const alert = { ...smoke.responderAlert };
        if (smoke.state.responderTier === 'community') {
          delete alert.blood_type; delete alert.allergies; alert.medicalDetailsRedacted = true;
        }
        return Response.json([alert]);
      }
      if (path.endsWith('/emergency/live-response')) {
        const { alert_id: id, latitude, longitude, status } = smoke.responderAlert;
        return Response.json({ incidents: [{ id, latitude, longitude, status }], responders: [], asOf: Date.now() });
      }
      if (path.endsWith('/emergency/91/status')) {
        const { status } = JSON.parse(options.body);
        smoke.responderChanges.push(status);
        if (smoke.denyResponderAction ||
            (smoke.state.responderTier !== 'clinical' && status !== 'acknowledged')) {
          smoke.denyResponderAction = false;
          smoke.state.responderTier = 'community';
          return Response.json({ code: 'RESPONDER_ACTION_FORBIDDEN', error: 'Staff action restricted' }, { status: 403 });
        }
        smoke.responderAlert.status = status;
        return Response.json({});
      }
      return smoke.originalResponderFetch(input, options);
    };
    smoke.state.responderTier = 'community';
    smoke.state.liveMapAllowed = true;
    window.dispatchEvent(new Event('focus'));
  })()`);

  const band = '.app-content .sos-band';
  const actions = scope => run(`Array.from(document.querySelectorAll(${JSON.stringify(scope)} + ' [data-action]')).map(button => button.dataset.action)`);
  const control = (scope, action) => `document.querySelector(${JSON.stringify(`${scope} [data-action="${action}"]`)})`;
  const status = (scope, value) => `document.querySelector(${JSON.stringify(`${scope} .sos-band__card`)})?.dataset.status === ${JSON.stringify(value)}`;
  const verifyClinicalPanel = async scope => {
    await wait(`document.querySelector(${JSON.stringify(scope)})?.textContent.includes('Synthetic allergy')`);
    const panel = await run(`(() => {
      const panel = document.querySelector(${JSON.stringify(scope)});
      return {
        title: panel.querySelector('h2').textContent,
        notes: panel.querySelector('.sos-band__notes span:last-child').textContent,
        phone: panel.querySelector('a[href^="tel:"]').getAttribute('href'),
        time: panel.querySelector('time').textContent,
      };
    })()`);
    assert.equal(panel.title, 'Active SOS');
    assert.match(panel.notes, /Fixture notes.*Synthetic campus gate.*16\.00000, 120\.00000/);
    assert.equal(panel.phone, 'tel:0000000000');
    assert.match(panel.time, /PHT$/);
  };
  const changeTier = async tier => {
    await run(`smoke.state.responderTier = ${JSON.stringify(tier)}; window.dispatchEvent(new Event('focus'))`);
  };
  const click = (scope, text) => run(`smoke.click(${JSON.stringify(text)}, ${JSON.stringify(scope + ' button')})`);
  const openMapFrom = async (scope, returnTo) => {
    await wait(`Array.from(document.querySelectorAll(${JSON.stringify(scope + ' button')})).some(button => button.textContent.includes('Open map'))`);
    await click(scope, 'Open map');
    await wait("document.querySelector('.live-response__entry[aria-pressed=true]')?.textContent.includes('SOS #91')");
    await wait(`(() => {
      const map = document.querySelector('.live-response__map')?.getBoundingClientRect();
      const pin = document.querySelector('.live-response-pin--sos.is-selected')?.getBoundingClientRect();
      return pin && Math.abs(pin.left + pin.width / 2 - (map.left + map.width / 2)) < 4 &&
        Math.abs(pin.top + pin.height / 2 - (map.top + map.height / 2)) < 4;
    })()`);
    await run(`smoke.click(${JSON.stringify(returnTo)}, '.sb-item')`);
  };
  await wait("document.querySelector('.doctor-console .sos-band')?.textContent.includes('Fixture Responder SOS')");
  assert.deepEqual(await actions(band), ['acknowledged']);
  assert.match(await run("document.querySelector('.sos-band').textContent"), /Medical details restricted/);
  assert.doesNotMatch(await run("document.querySelector('.sos-band').textContent"), /Synthetic allergy|O\+/);
  await click(band, 'Acknowledge');
  await wait(status(band, 'acknowledged'));
  await changeTier('clinical');
  await verifyClinicalPanel('.doctor-console .sos-band');
  assert.deepEqual(await actions(band), ['dispatched', 'resolved', 'false_alarm', 'map']);
  await run("smoke.role('DENTIST')");
  await verifyClinicalPanel('.doctor-console .sos-band');
  await run("smoke.click('Alert history', '.sb-item')");
  await verifyClinicalPanel('.rh-workspace .sos-band');
  await run("smoke.role('DOCTOR')");
  await run("smoke.click('Queue', '.sb-item')");
  await openMapFrom('.doctor-console .sos-band', 'Queue');
  await wait(control(band, 'dispatched'));
  await click(band, 'Dispatch');
  await wait(status(band, 'dispatched'));
  await run('smoke.denyResponderAction = true');
  await click(band, 'Resolve');
  await wait(`!${control(band, 'resolved')} && (${status(band, 'dispatched')})`);
  assert.equal(await run('smoke.responderAlert.status'), 'dispatched', 'Denied closure leaves the incident open');
  await changeTier(null);
  await wait("!document.querySelector('.sos-band')");

  await run("smoke.responderAlert.status = 'triggered'; smoke.role('EMERGENCY_RESPONDER')");
  await changeTier('community');
  await wait(status(band, 'triggered'));
  assert.deepEqual(await actions(band), ['acknowledged']);
  await click(band, 'Acknowledge');
  await wait(status(band, 'acknowledged'));
  await changeTier('clinical');
  await verifyClinicalPanel(band);
  await openMapFrom(band, 'Dispatch');
  await wait(control(band, 'resolved'));
  await run('smoke.denyResponderAction = true');
  await click(band, 'Resolve');
  await wait(`!${control(band, 'resolved')} && (${status(band, 'acknowledged')})`);
  assert.equal(await run('smoke.responderAlert.status'), 'acknowledged');

  await run("smoke.responderAlert.status = 'triggered'; smoke.role('NURSE')");
  await wait("document.querySelector('#nc-sos')?.textContent.includes('Fixture Responder SOS')");
  await run("smoke.click('Analytics', '.sb-item')");
  await wait(`(() => {
    const dashboard = document.querySelector('main.an-dashboard');
    return dashboard?.previousElementSibling?.getAttribute('role') === 'alert' &&
      !dashboard.getAnimations().length;
  })()`);
  const alertGap = await run(`(() => {
    const dashboard = document.querySelector('main.an-dashboard');
    return dashboard.querySelector('.an-header').getBoundingClientRect().top -
      dashboard.previousElementSibling.getBoundingClientRect().bottom;
  })()`);
  assert.ok(alertGap >= 15.5, `Analytics header needs space below the SOS alert (gap: ${alertGap}px)`);
  await click('.app-content [role=alert]', 'Open triage board');
  await wait("document.querySelector('#nc-sos')?.textContent.includes('Fixture Responder SOS')");
  assert.deepEqual(await actions('#nc-sos'), ['acknowledged']);
  await changeTier('clinical');
  await verifyClinicalPanel('#nc-sos');
  await openMapFrom('#nc-sos', 'Triage');
  await wait(control('#nc-sos', 'resolved'));
  await click('#nc-sos', 'Resolve');
  await wait("document.querySelector('dialog[open]')?.textContent.includes('Close this SOS as resolved?')");
  await changeTier('community');
  await wait("!document.querySelector('dialog[open]')");

  await run(`window.fetch = smoke.originalResponderFetch;
    smoke.state.responderTier = 'clinical';
    smoke.state.liveMapAllowed = false;
    smoke.state.activeSos = [];
    window.dispatchEvent(new Event('focus'));
    smoke.role('DOCTOR');`);
  await wait("document.querySelector('#rx-frequency') && !document.querySelector('.sos-band')");
  console.log('Shared SOS panel checks passed across the clinic consoles, Dispatch and Alert history.');
}
