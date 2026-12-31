/*
 * End-to-end tests: jogging, zeroing, setting and going to positions, work
 * offsets and units. Each test name starts with its case ID in
 * docs/testing/test-plan.md.
 */

import { after, before, test } from 'node:test';
import { setup, assert, assertNoErrors, until, confirmOpen, sentLines, waitForSent, workPositions } from './helpers.mjs';

let env;
before(async () => { env = await setup(); });
after(() => env.teardown());

test('[JOG-01] X+ with step 1 jogs 1 mm in +X', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#step-seg button:text-is("1")');
    await page.click('[data-jog="X+"]');
    const line = await waitForSent(page, /^\$J=/);
    assert.match(line, /^\$J=G91 G21 X1 F\d+/);
    await until(page, () => document.querySelector('.dro-work')?.textContent.includes('13.5'));
    assertNoErrors(page);
});

test('[JOG-02] Y- with step 10 jogs 10 mm in -Y', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#step-seg button:text-is("10")');
    await page.click('[data-jog="Y-"]');
    assert.match(await waitForSent(page, /^\$J=/), /^\$J=G91 G21 Y-10 F\d+/);
});

test('[JOG-06] in inches the steps are inches and so is the jog', async () => {
    const page = await env.open({ hash: 'machine', query: 'units=in' });
    const steps = await page.$$eval('#step-seg button', (bs) => bs.map((b) => b.textContent.trim()));
    assert.ok(steps.includes('0.001') && steps.includes('1'), `steps ${steps}`);
    await page.click('#step-seg button:text-is("0.1")');
    await page.click('[data-jog="X+"]');
    // The jog goes out in millimeters (G21), the same distance as 0.1 in.
    assert.match(await waitForSent(page, /^\$J=/), /^\$J=G91 G21 X2\.54 F/);
});

test('[ZRO-01] Zero XY asks first; Cancel and Escape send nothing', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#zero-xy');
    assert.equal(await confirmOpen(page), true);
    assert.match(await page.textContent('#confirm-message'), /12\.500|12\.5/, 'shows the X value about to be replaced');
    await page.click('#confirm-cancel');
    await page.click('#zero-xy');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal((await sentLines(page)).filter((l) => /G10/.test(l)).length, 0);
});

test('[ZRO-02] Zero XY confirmed sets X and Y to 0 without moving', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#zero-xy');
    await page.click('#confirm-ok');
    assert.match(await waitForSent(page, /^G10 L20/), /^G10 L20 P1 X0 Y0$/);
    await until(page, () => {
        const w = [...document.querySelectorAll('.dro-work')].map((e) => e.textContent.trim());
        return /^-?0\.000$/.test(w[0]) && /^-?0\.000$/.test(w[1]);
    });
    assert.equal((await sentLines(page)).some((l) => /^(G0|G1)\b|^\$J/.test(l)), false, 'no motion');
});

test('[ZRO-04] with confirmations off, X0 Y0 moves without asking', async () => {
    const page = await env.open({ hash: 'machine', settings: { confirmZero: false } });
    await page.click('#goto-xy0');
    await waitForSent(page, /^G0 X0 Y0/);
    assert.equal(await confirmOpen(page), false);
});

test('[ZRO-05] X0 Y0 asks, saying it moves at rapid speed at the current Z', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#goto-xy0');
    assert.equal(await confirmOpen(page), true);
    assert.match(await page.textContent('#confirm-message'), /rapid/i);
    assert.match(await page.textContent('#confirm-message'), /Z/);
    await page.click('#confirm-cancel');
    assert.equal((await sentLines(page)).length, 0);
});

test('[POS-01] the keypad: 25.4 Enter 2 ÷ gives 12.7', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('.dro-value >> nth=2');
    for (const key of ['2', '5', '.', '4', 'enter', '2', '/']) {
        await page.click(`#set-dialog [data-key="${key}"]`);
    }
    assert.match(await page.textContent('#calc-entry'), /^12\.7/);
});

test('[POS-02] Set Z here sets Z without moving', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('.dro-value >> nth=2');
    for (const key of ['2', '5', '.', '4', 'enter', '2', '/']) {
        await page.click(`#set-dialog [data-key="${key}"]`);
    }
    await page.click('#set-here');
    assert.match(await waitForSent(page, /^G10 L20/), /^G10 L20 P1 Z12\.7$/);
    await until(page, () => document.querySelectorAll('.dro-work')[2]?.textContent.trim() === '12.700');
    assert.equal((await sentLines(page)).some((l) => /^(G0|G1)\b|^\$J/.test(l)), false, 'no motion');
});

test('[POS-03] Go to X moves to that X in the work offset', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('.dro-value >> nth=0');
    await page.click('#set-dialog [data-key="1"]');
    await page.click('#set-dialog [data-key="0"]');
    await page.click('#go-to');
    if (await confirmOpen(page)) {
        await page.click('#confirm-ok');
    }
    assert.match(await waitForSent(page, /^G0 /), /^G0 X10$/);
    await until(page, () => document.querySelector('.dro-work')?.textContent.trim() === '10.000');
});

test('[OFS-01] tapping G55 switches the work offset', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#wcs-seg button:text-is("G55")');
    if (await confirmOpen(page)) {
        await page.click('#confirm-ok');
    }
    await waitForSent(page, /^G55$/);
    await until(page, () => document.querySelector('#wcs-seg [aria-pressed="true"]')?.textContent.trim() === 'G55');
});

test('[UNT-01] tapping in switches the controller to G20', async () => {
    const page = await env.open({ hash: 'machine' });
    await page.click('#units-seg button:text-is("in")');
    if (await confirmOpen(page)) {
        await page.click('#confirm-ok');
    }
    await waitForSent(page, /^G20$/);
    await until(page, () => [...document.querySelectorAll('#step-seg button')].some((b) => b.textContent.trim() === '0.001'));
    assertNoErrors(page);
});
