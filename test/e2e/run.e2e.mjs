/*
 * End-to-end tests: running a job, what locks during it, tool changes,
 * refused lines, overrides. Each test name starts with its case ID in
 * docs/testing/test-plan.md.
 *
 * The mock runs a job about 10 lines a second (short-air-cut.nc: 27 lines),
 * pauses at an M6 (two-tools.nc), and refuses line N with ?joberror=N.
 */

import { after, before, test } from 'node:test';
import { setup, assert, assertNoErrors, until, confirmOpen, commands, sentLines } from './helpers.mjs';

let env;
before(async () => { env = await setup(); });
after(() => env.teardown());

/** Opens the tablet with a program loaded, on the Machine tab. */
async function withProgram(file, query = '') {
    const page = await env.open({ hash: 'files', query });
    await until(page, (n) => [...document.querySelectorAll('#files-list .file-name')].some((e) => e.textContent.trim() === n), file);
    await page.click(`.file-row:has-text("${file}")`);
    await page.click('.file-actions .btn');
    await until(page, (n) => document.querySelector('#run-name')?.textContent.includes(n), file);
    await until(page, () => !document.querySelector('#run-start').disabled);
    return page;
}

const workflow = (page) => page.evaluate(() => (window.__cmds || []).map((c) => c[0]).filter((c) => c.startsWith('gcode:')));

test('[RUN-09] without a program, the G-code view is off and Open Files is offered', async () => {
    const page = await env.open({ hash: 'machine' });
    assert.equal(await page.isVisible('#run-empty'), true);
    const gcodeButton = page.locator('#run-view-seg button', { hasText: 'G-code' });
    if (await gcodeButton.count()) {
        assert.equal(await gcodeButton.isDisabled(), true);
    }
    assert.equal(await page.isVisible('#run-start'), false);
});

test('[RUN-01] Start runs the job and locks the controls', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-start');
    await until(page, () => /Run/.test(document.querySelector('#state-pill').textContent));
    assert.ok((await workflow(page)).includes('gcode:start'));
    assert.equal(await page.isDisabled('[data-jog="X+"]'), true, 'jogging locked');
    assert.equal(await page.isDisabled('#zero-xy'), true, 'zeroing locked');
    assert.equal(await page.isDisabled('#home-button'), true, 'homing locked');
    assertNoErrors(page);
});

test('[JOG-16] [SPN-08] [MDI-06] [FIL-07] during a job, running or paused, nothing can be sent', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-start');
    await until(page, () => /Run/.test(document.querySelector('#state-pill').textContent));
    await page.click('#run-pause');
    await until(page, () => /Hold/.test(document.querySelector('#state-pill').textContent));
    const before = (await sentLines(page)).length;
    // Jogging and zeroing
    assert.equal(await page.isDisabled('[data-jog="X+"]'), true);
    assert.equal(await page.isDisabled('#goto-xy0'), true);
    // The spindle sheet is hidden
    assert.equal(await page.isVisible('#spindle-open'), false);
    // MDI
    await page.goto(page.url().replace(/#.*$/, '#/mdi'));
    await until(page, () => /Hold/.test(document.querySelector('#state-pill').textContent));
    assert.equal(await page.isDisabled('#mdi-input') || await page.isDisabled('#mdi-keys [data-key="send"]'), true);
    // Files: no Load while a job is paused
    await page.goto(page.url().replace(/#.*$/, '#/files'));
    await until(page, () => document.querySelectorAll('#files-list .file-name').length > 0);
    await page.click('.file-row:has-text("two-tools.nc")');
    const load = page.locator('.file-actions .btn');
    assert.ok(!(await load.count()) || await load.first().isDisabled(), 'Load is off');
    assert.equal((await sentLines(page)).length, before, 'nothing was sent');
    assert.equal((await commands(page)).some((c) => c.startsWith('watchdir:load two-tools')), false);
});

test('[RUN-02] progress shows the line, and the elapsed time ticks', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-start');
    await until(page, () => /\b\d+\b.*\b27\b/.test(document.querySelector('#run-progress-text').textContent));
    await page.click('#run-pause');
    const first = await page.textContent('#run-progress-text');
    await page.waitForTimeout(2200);
    const later = await page.textContent('#run-progress-text');
    assert.notEqual(first, later, 'the elapsed time moves on while paused');
});

test('[RUN-03] Pause holds; Resume continues without asking', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-start');
    await until(page, () => /Run/.test(document.querySelector('#state-pill').textContent));
    await page.click('#run-pause');
    await until(page, () => /Hold/.test(document.querySelector('#state-pill').textContent));
    await page.click('#run-resume');
    assert.equal(await confirmOpen(page), false);
    await until(page, () => /Run/.test(document.querySelector('#state-pill').textContent));
    assert.deepEqual((await workflow(page)).slice(-3), ['gcode:start', 'gcode:pause', 'gcode:resume']);
});

test('[RUN-04] Stop ends the job and unlocks the controls', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-start');
    await until(page, () => /Run/.test(document.querySelector('#state-pill').textContent));
    await page.click('#run-stop');
    if (await confirmOpen(page)) {
        await page.click('#confirm-ok');
    }
    await until(page, () => (window.__cmds || []).some((c) => c[0] === 'gcode:stop'));
    await until(page, () => /Idle/.test(document.querySelector('#state-pill').textContent) && !document.querySelector('[data-jog="X+"]').disabled);
});

test('[RUN-05] a finished job shows as done and unlocks', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-start');
    await until(page, () => /Run/.test(document.querySelector('#state-pill').textContent));
    await until(page, () => /Idle/.test(document.querySelector('#state-pill').textContent), undefined, 15000);
    await until(page, () => /Finished in \d+:\d\d/.test(document.querySelector('#run-progress-text').textContent));
    assert.match(await page.textContent('#run-percent'), /100/);
    assert.equal(await page.isEnabled('[data-jog="X+"]'), true);
});

test('[RUN-06] at an M6 the job pauses, names the tool, and asks before resuming', async () => {
    const page = await withProgram('two-tools.nc');
    await page.click('#run-start');
    await until(page, () => document.querySelector('#run-hold')?.offsetParent !== null && /T2|2/.test(document.querySelector('#run-hold').textContent), undefined, 10000);
    assert.match(await page.textContent('#run-hold-title'), /tool/i);
    await page.click('#run-resume');
    assert.equal(await confirmOpen(page), true);
    assert.equal((await workflow(page)).includes('gcode:resume'), false, 'nothing before the answer');
    await page.click('#confirm-ok');
    await until(page, () => (window.__cmds || []).some((c) => c[0] === 'gcode:resume'));
});

test('[RUN-07] a refused line pauses the job, shows red, and Resume asks', async () => {
    const page = await withProgram('short-air-cut.nc', 'joberror=6');
    await page.click('#run-start');
    await until(page, () => /error:22/.test(document.querySelector('#run-hold')?.textContent || ''), undefined, 10000);
    await page.click('#run-view-seg button:has-text("G-code")');
    await until(page, () => [...document.querySelectorAll('#gcode-list .error, #gcode-list [data-state="error"]')].length > 0);
    await page.click('#run-resume');
    assert.equal(await confirmOpen(page), true);
    await page.click('#confirm-cancel');
    assert.equal((await workflow(page)).includes('gcode:resume'), false);
});

test('[RUN-14] Unload takes the program away', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-unload');
    if (await confirmOpen(page)) {
        await page.click('#confirm-ok');
    }
    await until(page, () => document.querySelector('#run-empty')?.offsetParent !== null);
    assert.ok((await commands(page)).includes('gcode:unload'));
});

test('[OVR-04] Rapid 50 % sends the rapid override', async () => {
    const page = await withProgram('short-air-cut.nc');
    await page.click('#run-start');
    await until(page, () => /Run/.test(document.querySelector('#state-pill').textContent));
    await page.click('#run-rapid button:text("50%")');
    await until(page, () => (window.__cmds || []).some((c) => c[0] === 'rapidOverride' && c[1] === 50));
    assertNoErrors(page);
});
