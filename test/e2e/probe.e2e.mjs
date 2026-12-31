/*
 * End-to-end tests: probe runs on the mock machine. Each test name starts
 * with its case ID in docs/testing/test-plan.md.
 *
 * The mock's G38.2 touches 60 % of the way; ?probe=fail makes it alarm instead.
 */

import { after, before, test } from 'node:test';
import { setup, assert, assertNoErrors, until, confirmOpen, gcodeSent, commands } from './helpers.mjs';

const common = { wall: 0, fastFeed: 100, slowFeed: 25, search: 15, pause: 0.5, moveFeed: 500,
    checkContinuity: false, conductiveOnly: false, spindleOff: true, switchType: 'NO' };
const PROFILES = {
    version: 1,
    profiles: [
        { ...common, id: 'plate', name: 'Plate 20 mm', kind: 'plate', operations: ['z', 'edge'], thickness: 20, tipDiameter: 0, release: 1, retract: 10 },
        { ...common, id: 'p3d', name: '3D probe', kind: 'probe3d', operations: ['z', 'edge', 'corner', 'bore'], thickness: 0, tipDiameter: 2, release: 1.5, retract: 5 }
    ]
};

let env;
before(async () => { env = await setup({ state: { probe: PROFILES } }); });
after(() => env.teardown());

/** Opens the Probe tab and picks a probe and an operation. */
async function prepare({ profile, operation, query = '' }) {
    const page = await env.open({ hash: 'probe', query });
    await until(page, () => document.querySelectorAll('#probe-profile-seg button').length >= 2);
    await page.click(`#probe-profile-seg button:has-text("${profile}")`);
    await page.click(`#probe-op-seg button:has-text("${operation}")`);
    await until(page, () => !document.querySelector('#probe-run').disabled);
    return page;
}

async function start(page) {
    await page.click('#probe-run');
    assert.equal(await confirmOpen(page), true, 'it asks first');
    assert.equal((await gcodeSent(page)).length, 0, 'nothing sent before the answer');
    await page.click('#confirm-ok');
}

/** Waits until the run is over, and returns its status text. */
async function finished(page, timeout = 15000) {
    await until(page, () => /^(Done|.*(fail|stop|alarm|no contact))/i.test(document.querySelector('#probe-status')?.innerText.trim() || '')
        && !document.querySelector('#probe-op-seg button').disabled, undefined, timeout);
    return page.innerText('#probe-status');
}

/** @return the lines the simulated machine ran */
const fed = (page) => page.evaluate(() => window.__fed || []);

test('[PRB-05] Z surface with a plate: two touches, then Z0 a plate thickness below the touch', async () => {
    const page = await prepare({ profile: 'Plate 20 mm', operation: 'Z' });
    await start(page);
    assert.match(await finished(page), /^Done/);
    const ran = await fed(page);
    assert.equal(ran.filter((l) => /G38\.2/.test(l)).length, 2, 'a fast and a slow touch');
    const g10 = ran.filter((l) => /^G10 L2/.test(l));
    assert.equal(g10.length, 1);
    // The mock's slow touch is at machine Z -12.2; the stock's surface is the plate (20 mm) lower.
    assert.match(g10[0], /^G10 L2 P1 Z-32\.2\d*$/);
    assert.match(await page.innerText('#probe-result'), /Surface Z[\s\S]*-32\.2/);
    assertNoErrors(page);
});

test('[PRB-11] bore center in X and Y gives the center and the diameter', async () => {
    const page = await prepare({ profile: '3D probe', operation: 'Bore' });
    await start(page);
    assert.match(await finished(page, 30000), /^Done/);
    const result = await page.innerText('#probe-result');
    assert.match(result, /X/);
    assert.match(result, /Y/);
    assert.match(result, /[ØD]|diameter/i);
    assert.equal((await fed(page)).filter((l) => /G38\.2/.test(l)).length, 8, 'two touches on each of four sides');
});

test('[PRB-13] Stop holds the motion and ends the run', async () => {
    const page = await prepare({ profile: '3D probe', operation: 'Corner' });
    await start(page);
    await until(page, () => (window.__cmds || []).some((c) => c[0] === 'gcode'));
    await page.waitForTimeout(500);
    await page.click('#probe-stop');
    await until(page, () => (window.__commands || []).includes('feedhold'));
    await finished(page, 10000);
    assert.equal((await fed(page)).some((l) => /^G10 L2/.test(l)), false, 'no zero was set');
    assert.ok((await commands(page)).some((c) => c === 'reset' || c === 'feeder:stop'));
});

test('[PRB-14] a touch that finds nothing: alarm, the run fails, no zero is set', async () => {
    const page = await prepare({ profile: 'Plate 20 mm', operation: 'Z', query: 'probe=fail' });
    await start(page);
    await until(page, () => /Alarm/.test(document.querySelector('#state-pill').textContent), undefined, 10000);
    await finished(page);
    const ran = await fed(page);
    assert.ok(ran.some((l) => /G38\.2/.test(l)), 'it tried to touch');
    assert.equal(ran.some((l) => /^G10 L2/.test(l)), false, 'no zero was set from a missing touch');
});
