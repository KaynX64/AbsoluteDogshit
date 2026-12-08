import assert from 'node:assert/strict';

function measureClinic(panel, colors) {
  const section = document.querySelector(panel);
  const root = document.documentElement;
  const probe = document.createElement('span');
  document.body.append(probe);
  const resolve = token => {
    probe.style.color = `var(--${token})`;
    return getComputedStyle(probe).color;
  };
  const failures = [];
  for (const [selector, properties] of Object.entries(colors)) {
    for (const element of document.querySelectorAll(selector)) {
      const style = getComputedStyle(element);
      for (const [property, token] of Object.entries(properties)) {
        if (style[property] !== resolve(token)) {
          failures.push(`${selector} ${property}: ${style[property]} instead of ${resolve(token)}`);
        }
      }
    }
  }
  probe.remove();

  const card = document.querySelector('.doctor-patient-card');
  const workspace = document.querySelector('#desktop-workspace');
  const main = workspace.closest('.app-main');
  const columns = selector => getComputedStyle(document.querySelector(selector)).gridTemplateColumns.split(' ').length;
  const fits = element => element.scrollWidth <= element.clientWidth + 1;
  const editor = section.querySelector('.rx-v2-content');
  const fulfillment = editor?.querySelector('#rx-fulfillment');
  const editorScrolls = editor && editor.scrollHeight > editor.clientHeight + 1;
  let lastEditorFieldReachable = false;
  if (editorScrolls) {
    const field = editor.querySelector('#rx-notes');
    const { top, bottom } = editor.getBoundingClientRect();
    editor.scrollTop = editor.scrollHeight;
    const bounds = field.getBoundingClientRect();
    lastEditorFieldReachable = bounds.top >= top - 1 && bounds.bottom <= bottom + 1;
    editor.scrollTop = 0;
  }
  return {
    failures,
    paneColumns: columns('.doctor-clinic-layout'),
    vitalColumns: columns('.doctor-vitals-grid'),
    horizontalFit: [section, card, workspace].every(fits),
    contained: getComputedStyle(main).overflowY === 'hidden' &&
      root.scrollHeight <= innerHeight + 1 && section.scrollHeight <= section.clientHeight + 1,
    readable: [...section.querySelectorAll('input, select, textarea, button')]
      .filter(element => element.getClientRects().length && !element.closest('.rx-v2-item-strip')
        && !(editorScrolls && editor.contains(element)))
      .every(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.bottom <= innerHeight + 1 && bounds.top >= 0 && bounds.width > 0;
      }),
    editorScrolls,
    lastEditorFieldReachable,
    fulfillmentFits: !fulfillment || fulfillment.scrollHeight <= fulfillment.clientHeight + 1,
    flows: getComputedStyle(main).overflowY === 'auto' && main.scrollHeight > main.clientHeight,
    patientWidth: card.clientWidth,
    sectionWidth: section.clientWidth,
    sectionHeight: [section.clientHeight, section.scrollHeight],
    rootHeight: root.scrollHeight,
  };
}

export async function verifyClinicThemes(run, wait, resize, screenshot, initialMode) {
  const presets = [['brand', 'LeoVital'], ['blossom', 'Blossom'], ['sunrise', 'Sunrise']];
  const fieldColors = { backgroundColor: 'surface', color: 'text', borderTopColor: 'border' };
  const primaryColors = { backgroundColor: 'primary', color: 'text-on-primary' };
  const panels = [
    ['prescription', '#doctor-document-tab-rx', '#doctor-document-rx', {
      '#rx-generic, #rx-instructions, #rx-validity': fieldColors,
      '.rx-v2-footer > button': primaryColors,
    }],
    ['clearance', '#doctor-document-tab-clearance', '#doctor-document-clearance', {
      '#clearance-purpose, #clearance-expiry, #clearance-remarks': fieldColors,
      '.doctor-clearance-submit': primaryColors,
    }],
    ['encounter', '#doctor-tab-encounter', '#doctor-encounter-panel', {
      '#encounter-complaint, #encounter-diagnosis, #encounter-plan, #encounter-notes': fieldColors,
      '.doctor-writing-field > label': { color: 'text-sub' },
      '.doctor-encounter-actions > button': primaryColors,
    }],
  ];
  const cardColors = {
    '.doctor-patient-card': { backgroundColor: 'surface' },
    '.doctor-patient-monogram': { backgroundColor: 'primary-tint', color: 'primary' },
    '.doctor-vitals-grid > div': { backgroundColor: 'surface-3' },
  };
  const selectTheme = async (mode, preset, name) => {
    await run("smoke.click('Settings', '.sb-link')");
    await wait("document.querySelector('.settings-pop')?.getClientRects().length");
    await run(`smoke.click('${mode}', '[aria-label="Color mode"] [role=radio]');
      smoke.click('${name}', '[aria-label="Theme preset"] [role=radio]');
      document.querySelector('.settings-close').click(); document.activeElement.blur();`);
    await wait(`document.documentElement.dataset.themeMode === '${mode}'
      && document.documentElement.dataset.themePreset === '${preset}'`);
  };
  for (const role of ['DOCTOR', 'DENTIST']) {
    if (role === 'DENTIST') {
      await run("smoke.role('DENTIST')");
      await wait("document.querySelector('#doctor-tab-dental')");
    }
    for (const mode of ['light', 'dark']) {
      for (const [preset, name] of presets) {
        await resize(1920, 1080);
        await selectTheme(mode, preset, name);
        for (const [panelName, tab, section, panelColors] of panels) {
          if (panelName !== 'encounter') await run("document.querySelector('#doctor-tab-documents').click()");
          await run(`document.querySelector('${tab}').click()`);
          await wait(`document.querySelector('${section}')?.getClientRects().length`);
          let wideCard;
          for (const [width, height] of [[1920, 1080], [1024, 700], [340, 650]]) {
            await resize(width, height);
            await run("document.querySelector('.app-main').scrollTop = 0");
            const result = await run(`(${measureClinic})(${JSON.stringify(section)}, ${JSON.stringify({ ...panelColors, ...cardColors })})`);
            const label = `${role} ${name} ${mode} ${width}×${height} ${panelName}`;
            assert.deepEqual(result.failures, [], label + ' uses the active theme');
            assert.equal(result.horizontalFit, true, label + ' fits horizontally: ' + JSON.stringify(result));
            if (width === 340) {
              assert.equal(result.paneColumns, 1, label + ' stacks the workspace');
              assert.equal(result.vitalColumns, 2, label + ' reflows the vitals');
              assert.equal(result.flows, true, label + ' can scroll');
            } else {
              assert.equal(result.paneColumns, 2, label + ' keeps the two panes');
              assert.equal(result.contained && result.readable, true,
                label + ' keeps fields and actions visible: ' + JSON.stringify(result));
              if (width === 1920) {
                wideCard = result.patientWidth;
                assert.ok(!result.editorScrolls, label + ' shows the full editor');
                if (role === 'DOCTOR') await screenshot(`clinic-${preset}-${mode}-${panelName}`);
              } else {
                assert.ok(result.patientWidth < wideCard, label + ' has a narrower patient card');
                assert.equal(result.vitalColumns, 2, label + ' keeps vitals readable in the compact patient card');
                if (result.editorScrolls) {
                  assert.equal(result.lastEditorFieldReachable, true, label + ' scrolls to the last editor field');
                }
                if (panelName === 'prescription') {
                  await run("smoke.fill(document.querySelector('#rx-fulfillment'), 'external')");
                  const external = await run(`(${measureClinic})(${JSON.stringify(section)}, {})`);
                  assert.equal(external.fulfillmentFits, true, label + ' keeps the selected fulfillment inside its control');
                  if (role === 'DOCTOR' && preset === 'brand') await screenshot(`clinic-compact-${mode}-prescription`);
                  await run("smoke.fill(document.querySelector('#rx-fulfillment'), 'clinic')");
                }
              }
            }
          }
        }
        console.log(`${role} ${name} ${mode}: consultation colors and responsive layouts passed.`);
      }
    }
  }
  await resize(1920, 1080);
  await run("smoke.role('DOCTOR')");
  await wait("!document.querySelector('#doctor-tab-dental')");
  await selectTheme(initialMode, 'brand', 'LeoVital');
}
