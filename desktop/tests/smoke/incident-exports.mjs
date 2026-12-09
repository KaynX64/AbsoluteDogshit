import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function verifyIncidentExports(run, wait, directory) {
  const dialog = '[aria-label="Export incident spreadsheets"]';
  const open = async () => {
    await run("smoke.click('Export spreadsheets', '.incident-records button')");
    await wait(`document.querySelector('${dialog} [role="status"]')?.textContent.includes('207 matching reports')`);
  };
  const fill = (selector, value) => run(`smoke.fill(document.querySelector('${dialog} ${selector}'), ${JSON.stringify(value)})`);
  const download = format => run(`smoke.click('Download ${format}', '${dialog} button')`);
  const assertDownload = async (filename, contents) => {
    const file = join(directory, filename);
    let state;
    for (let attempt = 0; attempt < 60; attempt++) {
      state = await readFile(file + '.state', 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (state) break;
      await delay(100);
    }
    assert.equal(state, 'completed', filename);
    assert.equal(await readFile(file, 'utf8'), contents);
  };

  await open();
  const campusMonth = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', dateStyle: 'short',
  }).format().slice(0, 7);
  assert.equal(await run(`document.querySelector('${dialog} input[type=month]').value`), campusMonth);
  await fill('select', 'year');
  await fill('input[type=number]', '2022');
  await wait(`document.querySelector('${dialog} [role="status"]')?.textContent.includes('No incident records match this period')`);
  assert.equal(await run(`document.querySelector('${dialog} .dialog-footer button:last-child').disabled`), true);

  await fill('select', 'range');
  await fill('.incident-export__range label:first-child input', '2024-03-01');
  await fill('.incident-export__range label:last-child input', '2024-02-29');
  await wait(`document.querySelector('${dialog} [role="alert"]')?.textContent.includes('End date must be on or after the start date')`);
  await fill('.incident-export__range label:first-child input', '2024-02-28');
  await wait(`document.querySelector('${dialog} [role="status"]')?.textContent.includes('207 matching reports')`);
  await download('CSV');
  await wait(`document.querySelector('${dialog} [role="alert"]')?.textContent.includes('Fixture export failed')`);
  assert.equal(await run(`document.querySelector('${dialog} .incident-export__range input').value`), '2024-02-28');
  await download('CSV');
  await wait(`!document.querySelector('${dialog}')`);
  await assertDownload('HealthLink-Incident-Records-2024-02-28-to-2024-02-29-1.csv', 'Fixture export data');

  await open();
  await fill('select', 'day');
  await fill('input[type=date]', '2024-02-29');
  await wait(`document.querySelector('${dialog} [role="status"]')?.textContent.includes('207 matching reports')`);
  await download('Excel');
  await assertDownload('HealthLink-Incident-Records-2024-02-29-1.xlsx', 'Fixture export data');

  const bundleDialog = '[aria-label="Download incident report PDFs"]';
  await run("smoke.click('Download PDFs', '.incident-records button')");
  await wait(`document.querySelector('${bundleDialog} [role="status"]')?.textContent.includes('207 matching reports')`);
  await run(`smoke.fill(document.querySelector('${bundleDialog} input[type=month]'), '2024-02')`);
  await wait(`document.querySelector('${bundleDialog} [role="status"]')?.textContent.includes('207 matching reports')`);
  await run(`smoke.click('Download ZIP', '${bundleDialog} button')`);
  await wait(`document.querySelector('${bundleDialog} [role="alert"]')?.textContent.includes('still being prepared')`);
  assert.equal(await run(`document.querySelector('${bundleDialog} input[type=month]').value`), '2024-02');
  await run(`smoke.click('Download ZIP', '${bundleDialog} button')`);
  await wait(`!document.querySelector('${bundleDialog}')`);
  await assertDownload('HealthLink-Incident-PDFs-2024-02-1.zip', 'Fixture export data');

  const allDialog = '[aria-label="Export all incident records"]';
  await run("smoke.click('Export All', '.incident-records button')");
  await run(`smoke.fill(document.querySelector('${allDialog} select'), 'range')`);
  await run(`smoke.fill(document.querySelector('${allDialog} .incident-export__range label:first-child input'), '2024-02-28');
    smoke.fill(document.querySelector('${allDialog} .incident-export__range label:last-child input'), '2024-02-29');`);
  await wait(`document.querySelector('${allDialog} [role="status"]')?.textContent.includes('207 matching reports')`);
  assert.deepEqual(await run(`[...document.querySelectorAll('${allDialog} .dialog-footer button')].map(button => button.textContent.trim())`),
    ['Cancel', 'Download All as ZIP']);
  await run(`smoke.click('Download All as ZIP', '${allDialog} button')`);
  await wait(`!document.querySelector('${allDialog}')`);
  await assertDownload('HealthLink-Incident-Export-All-2024-02-28-to-2024-02-29-1.zip', 'Fixture export data');
  assert.deepEqual(await run('smoke.state.incidentDownloads'), [
    { period: '2024-02-28..2024-02-29', format: 'csv' },
    { period: '2024-02-28..2024-02-29', format: 'csv' },
    { period: '2024-02-29', format: 'xlsx' },
    { period: '2024-02', format: 'zip' },
    { period: '2024-02', format: 'zip' },
    { period: '2024-02-28..2024-02-29', format: 'all' },
  ]);

  await run("smoke.click('View', '.incident-records button[title]')");
  await wait("document.querySelector('[aria-label=\"Incident record\"] iframe[src^=\"blob:\"]')");
  await run("smoke.click('Save PDF', '[aria-label=\"Incident record\"] button')");
  await assertDownload('incident-report-IR0001.pdf', '%PDF-1.4 fixture');
  // Intercept the native print dialog after the real preview fetch and iframe setup.
  await run(`Object.defineProperty(document.querySelector('[aria-label="Incident record"] iframe'), 'contentWindow', {
    value: { focus() {}, print() { smoke.state.incidentPrinted = true; } },
  }); smoke.click('Print', '[aria-label="Incident record"] button');`);
  assert.equal(await run('smoke.state.incidentPrinted'), true);
  console.log('Incident export date controls, ZIP and spreadsheet downloads, retry, and individual PDF actions passed.');
}
