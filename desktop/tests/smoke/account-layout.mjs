import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export async function verifyAccountLayout(run, wait, resize, screenshot, checkScroll) {
  await wait("document.querySelector('[aria-label=\"Active account records\"] tbody tr')");
  for (const [view, region, controls] of [
    ['Active accounts', 'Active account records', '.admin-account-toolbar, .admin-user-filterbar, .admin-account-help summary'],
    ['Archived accounts', 'Archived account records', '.admin-archived-toolbar, .admin-archived-filterbar'],
  ]) {
    await run(`smoke.click('${view}', '[role=tab]')`);
    await wait(`document.querySelector('[aria-label="${region}"] tbody tr')`);
    for (const [width, height] of [[1917, 1020], [1366, 768], [1024, 700]]) {
      await resize(width, height);
      await delay(300);
      await checkScroll(region, controls);
      const geometry = await run(`(() => {
        const pane = document.querySelector('[aria-label="${region}"]');
        pane.scrollTop = 0; pane.scrollLeft = 0;
        const fraction = pane.clientHeight / document.querySelector('#desktop-workspace').clientHeight;
        pane.scrollLeft = pane.scrollWidth;
        const lastCell = pane.querySelector('tbody tr td:last-child').getBoundingClientRect();
        const reachable = lastCell.right <= pane.getBoundingClientRect().right + 1;
        pane.scrollLeft = 0;
        return { fraction, reachable, controlsFit: Array.from(document.querySelectorAll('.admin-user-filterbar input, .admin-user-filterbar select, .admin-user-filterbar button')).every(element => {
          const rect = element.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth;
        }) };
      })()`);
      assert.ok(geometry.fraction >= (height >= 900 ? .65 : .4) && geometry.reachable && geometry.controlsFit,
        view + ' uses available space without cramping columns: ' + JSON.stringify(geometry));
      console.log(view + ' ' + width + 'x' + height + ' table uses ' + Math.round(geometry.fraction * 100) + '% of workspace height');
      await screenshot('accounts-' + (view === 'Active accounts' ? 'active-' : 'archived-') + width + '-' + height);
    }
  }
  const archivedCount = "document.querySelector('.admin-archived-toolbar [role=status]').textContent.trim()";
  const firstArchivedId = "document.querySelector('[aria-label=\"Archived account records\"] tbody td')?.textContent.trim()";
  assert.equal(await run(archivedCount), '30 of 30 accounts');
  await run("smoke.fill(document.querySelector('[aria-label=\"Filter archived accounts by role\"]'), 'DOCTOR')");
  await wait(`${archivedCount} === '4 of 30 accounts'`);
  await run("smoke.fill(document.querySelector('[aria-label=\"Sort archived accounts\"]'), 'archived_asc')");
  await wait(`${firstArchivedId} === '25'`);
  await run("smoke.fill(document.querySelector('[aria-label=\"Filter archived accounts by date\"]'), '7')");
  await wait(`${archivedCount} === '1 of 30 accounts' && ${firstArchivedId} === '1'`);
  await run("smoke.fill(document.querySelector('[aria-label=\"Search archived accounts\"]'), 'Fixture user 17')");
  await wait(`${archivedCount} === '0 of 30 accounts'`);
  await run("smoke.fill(document.querySelector('[aria-label=\"Search archived accounts\"]'), ''); smoke.fill(document.querySelector('[aria-label=\"Filter archived accounts by date\"]'), 'custom')");
  const archivedDay = await run("new Date(Date.now() - 9.5 * 86400000).toLocaleDateString('sv-SE')");
  await run(`smoke.fill(document.querySelector('[aria-label="Archived from"]'), '${archivedDay}')`);
  await wait(`${archivedCount} === '2 of 30 accounts'`);
  await run(`smoke.fill(document.querySelector('[aria-label="Archived to"]'), '${archivedDay}')`);
  await wait(`${archivedCount} === '1 of 30 accounts' && ${firstArchivedId} === '9'`);
  await run("smoke.click('Active accounts', '[role=tab]')");
  await wait("document.querySelector('[aria-label=\"Filter accounts by role\"]')");
  const accountBadge = "document.querySelector('.admin-account-counts [role=status]')";
  assert.equal(await run(`${accountBadge}.textContent.trim()`), '30 accounts');
  for (const role of ['DOCTOR', 'DENTIST', 'NURSE', 'STUDENT', 'FACULTY', 'NON_TEACHING', 'EMERGENCY_RESPONDER', 'ADMIN']) {
    await run(`smoke.fill(document.querySelector('[aria-label="Filter accounts by role"]'), '${role}')`);
    await wait(`document.querySelector('.admin-accounts-table tbody tr') && Array.from(document.querySelectorAll('.admin-account-roles > span:first-child')).every(element => element.textContent === '${role}')`);
    const rowCount = await run("document.querySelectorAll('.admin-accounts-table tbody tr').length");
    assert.equal(await run(`${accountBadge}.textContent.trim()`), `${rowCount} accounts`, `${role} badge matches the visible rows`);
  }
  await run("smoke.fill(document.querySelector('[aria-label=\"Filter accounts by role\"]'), 'DOCTOR'); smoke.fill(document.querySelector('[aria-label=\"Filter accounts by status\"]'), 'Suspended')");
  await wait(`${accountBadge}.textContent.trim() === '1 account'`);
  assert.equal(await run(`${accountBadge}.nextElementSibling.textContent.trim()`), '0 active · 1 suspended');
  await run("smoke.fill(document.querySelector('[aria-label=\"Filter accounts by role\"]'), 'ALL'); smoke.fill(document.querySelector('[aria-label=\"Filter accounts by status\"]'), 'Suspended')");
  await wait("document.querySelector('.admin-accounts-table tbody tr') && Array.from(document.querySelectorAll('.admin-accounts-table tbody td:nth-child(5)')).every(element => element.textContent.includes('Suspended'))");
  await run("smoke.fill(document.querySelector('[aria-label=\"Filter accounts by status\"]'), 'ALL'); document.querySelector('.admin-qualified-filter').click()");
  await wait("document.querySelector('.admin-accounts-table tbody tr') && Array.from(document.querySelectorAll('.admin-account-roles')).every(element => element.textContent.includes('QUALIFIED RESPONDER'))");
  await run("document.querySelector('.admin-qualified-filter').click(); smoke.fill(document.querySelector('[aria-label=\"Sort accounts\"]'), 'id_desc')");
  await wait("document.querySelector('.admin-accounts-table tbody tr td').textContent.trim() === '30'");
  await run("smoke.fill(document.querySelector('[aria-label=\"Search active accounts\"]'), 'Fixture user 21')");
  await wait("document.querySelectorAll('.admin-accounts-table tbody tr').length === 1 && document.querySelector('.admin-accounts-table tbody tr td').textContent.trim() === '21'");
  await run("smoke.fill(document.querySelector('[aria-label=\"Search active accounts\"]'), 'No fixture match')");
  await wait(`${accountBadge}.textContent.trim() === '0 accounts'`);
  await run("smoke.fill(document.querySelector('[aria-label=\"Search active accounts\"]'), ''); smoke.fill(document.querySelector('[aria-label=\"Sort accounts\"]'), 'id_asc'); document.querySelector('.admin-account-help summary').click()");
  await wait("document.querySelector('.admin-account-help[open]')");
  await checkScroll('Active account records', '.admin-account-help');
  await run("document.querySelector('.admin-account-help summary').click()");
  await resize(800, 600);
  await delay(300);
  assert.equal(await run(`(() => { const main = document.querySelector('.app-main'); main.scrollTop = main.scrollHeight;
    return getComputedStyle(main).overflowY === 'auto' && main.scrollTop > 0 && document.querySelector('.admin-account-help').getBoundingClientRect().bottom <= innerHeight + 1; })()`), true,
    'Small account windows retain the flowing layout and reachable help');
  await resize(1024, 720);
  await run("document.querySelector('.app-main').scrollTop = 0");
  await run(`Array.from(document.querySelectorAll('[aria-label="Active account records"] tbody tr'))
    .find(row => row.querySelector('.admin-account-roles > span').textContent === 'STUDENT').querySelector('button').click()`);
  await wait("document.getElementById('admin-temporary-password')");
  const resetDisabled = "document.querySelector('.admin-password-reset__submit').disabled";
  await run("smoke.fill(document.getElementById('admin-temporary-password'), 'Fixture123!'); document.querySelector('[aria-controls=\"admin-temporary-password\"]').click()");
  await wait("document.getElementById('admin-temporary-password').type === 'text'");
  assert.equal(await run("document.getElementById('admin-temporary-password').value"), 'Fixture123!', 'Showing the password preserves its value');
  await run("document.querySelector('[aria-controls=\"admin-temporary-password\"]').click()");
  await wait("document.getElementById('admin-temporary-password').type === 'password'");
  await run("document.getElementById('admin-temporary-password').dispatchEvent(new KeyboardEvent('keyup', { key: 'A', modifierCapsLock: true, bubbles: true }))");
  await wait("document.getElementById('admin-password-caps-lock')");
  await run("document.getElementById('admin-temporary-password').dispatchEvent(new KeyboardEvent('keyup', { key: 'a', modifierCapsLock: false, bubbles: true })); smoke.fill(document.getElementById('admin-temporary-password'), '')");
  await wait("!document.getElementById('admin-password-caps-lock')");
  assert.equal(await run(resetDisabled), true, 'Empty passwords cannot be submitted');
  assert.equal(await run("document.querySelectorAll('#admin-password-requirements li').length"), 3,
    'Requirements are visible before typing');
  for (const [password, valid] of [['abcdefgh12', false], ['abcdefghij12', true], ['Abcdef12', true], ['password', false], ['', false]]) {
    await run(`smoke.fill(document.getElementById('admin-temporary-password'), ${JSON.stringify(password)})`);
    await wait(`${resetDisabled} === ${!valid}`);
    assert.equal(await run("document.querySelectorAll('#admin-password-requirements [data-met=false]').length === 0"), valid,
      'Checklist and submit eligibility agree');
  }
  const sectionGap = await run(`(() => {
    const responder = document.querySelector('#admin-account-form .admin-responder-card');
    return responder.nextElementSibling.getBoundingClientRect().top - responder.getBoundingClientRect().bottom;
  })()`);
  assert.ok(Math.round(sectionGap) >= 20, `Responder and immunization panels have a 20px gap (measured ${sectionGap}px)`);
  await run("document.querySelector('.admin-password-reset').scrollIntoView({ block: 'center' })");
  await screenshot('account-password-requirements');
  await run("smoke.click('Close', 'dialog button')");

  const form = { role: "document.getElementById('create-user-role')", toggle: "document.querySelector('.admin-create-user-dialog .admin-responder-card [role=switch]')" };
  const selectRole = role => run(`smoke.fill(${form.role}, ${JSON.stringify(role)})`);
  await run("smoke.click('Add account', '.admin-account-counts button')");
  await wait(`${form.role}?.querySelector('[value=EMERGENCY_RESPONDER]:enabled')`);
  await selectRole('EMERGENCY_RESPONDER');
  await wait("document.querySelector('.admin-create-user-dialog .admin-responder-card')?.textContent.includes('assigned automatically')");
  assert.equal(await run(`Boolean(${form.toggle})`), false);
  for (const role of ['DOCTOR', 'NURSE', 'DENTIST']) {
    await selectRole(role);
    await wait(`${form.toggle}?.getAttribute('aria-checked') === 'false'`);
    await run(`${form.toggle}.click()`);
    await wait(`${form.toggle}?.getAttribute('aria-checked') === 'true'`);
  }
  await run(`for (const [label, value] of [['First name', 'Fixture'], ['Last name', 'Dentist'],
      ['Institutional email', 'dentist@example.invalid'], ['PRC / staff ID', 'SYNTHETIC-PRC']]) {
    smoke.fill([...document.querySelectorAll('.admin-create-user__body label')].find(item => item.textContent === label).parentElement.querySelector('input'), value);
  }`);
  await run(`${form.toggle}.scrollIntoView({block:'center'})`);
  await screenshot('create-account-qualified-responder');
  await run("document.querySelector('.admin-create-user__footer [type=submit]').click()");
  await wait("smoke.state.createdAccount?.role_code === 'DENTIST' && !document.querySelector('dialog[open]')");
  assert.equal(await run('smoke.state.createdAccount.is_qualified_responder'), true);

  await run("smoke.state.accountCaller = { is_super: false, codes: ['USERS_MANAGE'] }; smoke.click('Add account', '.admin-account-counts button')");
  await wait(`${form.role}?.querySelector('[value=ADMIN]:disabled')`);
  assert.equal(await run(`${form.role}.querySelector('[value=EMERGENCY_RESPONDER]').disabled`), true);
  await selectRole('NURSE');
  await wait(`${form.toggle}?.disabled && ${form.toggle}.getAttribute('aria-checked') === 'false'`);
  await run("smoke.click('Close', 'dialog button'); delete smoke.state.accountCaller");

  const editSwitch = "document.querySelector('#admin-account-form .admin-responder-card [role=switch]')";
  await run(`Array.from(document.querySelectorAll('[aria-label="Active account records"] tbody tr'))
    .find(row => row.querySelector('td').textContent.trim() === '3').querySelector('button').click()`);
  await wait(`${editSwitch}?.getAttribute('aria-checked') === 'false' && !${editSwitch}.disabled`);
  await run(`${editSwitch}.click(); ${editSwitch}.scrollIntoView({block:'center'})`);
  await wait(`${editSwitch}?.getAttribute('aria-checked') === 'true'`);
  await screenshot('edit-account-qualified-responder');
  await run(`for (const [label, value] of [['First name', 'Fixture'], ['Last name', 'Nurse']]) {
    smoke.fill([...document.querySelectorAll('#admin-account-form label')].find(item => item.textContent.trim() === label).parentElement.querySelector('input'), value);
  }
  document.getElementById('admin-account-form').requestSubmit()`);
  await wait("smoke.calls.some(([path, method, body]) => path.endsWith('/admin/users/3') && method === 'PUT' && JSON.parse(body).is_qualified_responder === true)");
  await wait("!document.querySelector('#admin-account-form')");
  console.log('Account layout checks passed: compact headings, filters, both lists, role/status/responder filtering, sorting, search, help and narrow fallback.');
}
