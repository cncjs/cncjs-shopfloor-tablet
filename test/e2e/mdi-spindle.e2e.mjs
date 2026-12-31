/*
 * End-to-end tests: the spindle and coolant sheet, MDI and macros.
 * Each test name starts with its case ID in docs/testing/test-plan.md.
 */

import { after, before, test } from 'node:test';
import { setup, assert, assertNoErrors, until, confirmOpen, sentLines, waitForSent, commands, PHONE } from './helpers.mjs';

let env;
before(async () => { env = await setup(); });
after(() => env.teardown());

test('[SPN-01] Start clockwise asks, then sends M3 with the speed', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#spindle-open');
    await page.fill('#spindle-speed', '9000');
    await page.click('#spindle-start');
    assert.equal(await confirmOpen(page), true);
    assert.equal((await sentLines(page)).some((l) => /^M3/.test(l)), false, 'nothing before the answer');
    await page.click('#confirm-ok');
    assert.match(await waitForSent(page, /^M3/), /^M3 S9000$/);
    await until(page, () => /9000|9,000|9.000/.test(document.querySelector('#spindle-status')?.textContent));
    assertNoErrors(page);
});

test('[SPN-02] a speed above $30 is refused with a note', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#spindle-open');
    await page.fill('#spindle-speed', '50000');
    await until(page, () => /24000|24,000|24.000/.test(document.querySelector('#spindle-speed-note')?.textContent));
    assert.equal(await page.isDisabled('#spindle-start'), true);
});

test('[SPN-05] Flood sends M8; then Flood is off and Off is on', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#spindle-open');
    assert.equal(await page.isDisabled('#coolant-off'), true);
    await page.click('#coolant-flood');
    assert.equal(await waitForSent(page, /^M8$/), 'M8');
    await until(page, () => document.querySelector('#coolant-flood').disabled && !document.querySelector('#coolant-off').disabled);
});

test('[MDI-01] a command typed on the G-code keyboard is sent and echoed', async () => {
    const page = await env.open({ hash: 'mdi', viewport: PHONE });
    for (const key of ['G', '1', 'X', '1', '0', 'F', '5', '0', '0']) {
        await page.click(`#mdi-keys [data-key="${key}"]`);
    }
    assert.equal((await page.inputValue('#mdi-input')).replace(/\s+/g, ''), 'G1X10F500');
    await page.click('#mdi-keys [data-key="send"]');
    const line = await waitForSent(page, /^G1/);
    assert.equal(line.replace(/\s+/g, ''), 'G1X10F500');
    await until(page, () => [...document.querySelectorAll('#mdi-console > *')].some((d) => d.textContent.includes('>') && d.textContent.includes('G1')));
    assertNoErrors(page);
});

test('[MDI-02] a refused line is red and explained', async () => {
    const page = await env.open({ hash: 'mdi' });
    await page.fill('#mdi-input', 'G7');
    await page.press('#mdi-input', 'Enter');
    await until(page, () => /error:20/.test(document.querySelector('#mdi-console').textContent));
    const text = await page.textContent('#mdi-console');
    assert.match(text, /error:20.*Unsupported or invalid G-code command/s);
});

test('[MDI-03] recent commands come back on the command line', async () => {
    const page = await env.open({ hash: 'mdi', settings: { mdiHistory: ['$G', 'G0 X12.5 Y4.25 Z5'] } });
    const recent = await page.$$eval('#mdi-recent .btn', (bs) => bs.map((b) => b.textContent.trim()));
    assert.ok(recent.includes('$G') && recent.includes('G0 X12.5 Y4.25 Z5'), `recent ${recent}`);
    await page.click('#mdi-recent .btn:text-is("$G")');
    assert.equal(await page.inputValue('#mdi-input'), '$G');
});

test('[MDI-04] Hide ok hides the ok lines; Clear empties the list', async () => {
    const page = await env.open({ hash: 'mdi' });
    await page.fill('#mdi-input', '$G');
    await page.press('#mdi-input', 'Enter');
    await until(page, () => document.querySelector('#mdi-console').textContent.includes('[GC:'));
    await page.click('#mdi-hide-ok');
    const visibleOk = await page.$$eval('#mdi-console > *', (ds) => ds.filter((d) => d.offsetParent && d.textContent.trim() === 'ok').length);
    assert.equal(visibleOk, 0);
    await page.click('#mdi-clear');
    await until(page, () => [...document.querySelectorAll('#mdi-console > *')].every((d) => d.classList.contains('empty')));
});

test('[MDI-05] in alarm, a red card explains it, with Unlock; $ commands still work', async () => {
    const page = await env.open({ hash: 'mdi', query: 'mock=alarm' });
    await until(page, () => document.querySelector('#mdi-alarm')?.offsetParent !== null);
    assert.match(await page.textContent('#mdi-alarm'), /ALARM:1|Hard limit/i);
    await page.fill('#mdi-input', '$$');
    await page.press('#mdi-input', 'Enter');
    await waitForSent(page, /^\$\$$/);
    await page.click('#mdi-alarm-unlock');
    await until(page, () => document.querySelector('#mdi-alarm').offsetParent === null);
    assert.ok((await commands(page)).includes('unlock'));
});

test('[MAC-01] a macro shows its first lines and asks before it runs', async () => {
    const page = await env.open({ hash: 'mdi' });
    await until(page, () => document.querySelectorAll('#mdi-macros .btn').length > 0);
    await page.click('#mdi-macros .btn:text-is("Park at rear")');
    assert.equal(await confirmOpen(page), true);
    assert.match(await page.textContent('#confirm-message'), /G53 G0 Z-5/);
    assert.equal((await commands(page)).some((c) => c.startsWith('macro:run')), false);
    await page.click('#confirm-ok');
    await until(page, () => (window.__commands || []).some((c) => c.startsWith('macro:run m2')));
    assertNoErrors(page);
});
