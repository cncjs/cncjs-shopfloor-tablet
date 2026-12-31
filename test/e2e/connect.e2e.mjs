/*
 * End-to-end tests: connecting, the header and machine states, the layout.
 * Each test name starts with its case ID in docs/testing/test-plan.md.
 */

import { after, before, test } from 'node:test';
import { setup, assert, assertNoErrors, until, PHONE, TABLET } from './helpers.mjs';

let env;
before(async () => { env = await setup(); });
after(() => env.teardown());

test('[CON-01] the connect screen lists the ports, with names and in use', async () => {
    const page = await env.open({ settings: null });
    await until(page, () => document.querySelectorAll('#port-list input, #port-list [data-port], #port-list li, #port-list button').length >= 3);
    const text = await page.textContent('#port-list');
    assert.match(text, /AnoleX 3030 Pro/);
    assert.match(text, /\/dev\/ttyACM0/);
    assert.match(text, /in use/i);
    assertNoErrors(page);
});

test('[CON-02] connecting lands on the Machine tab, Idle', async () => {
    const page = await env.open({ settings: null });
    await until(page, () => document.querySelector('#port-list')?.textContent.includes('AnoleX'));
    await page.click('#port-list >> text=AnoleX 3030 Pro');
    await page.click('#connect-button');
    await until(page, () => /Idle/.test(document.querySelector('#state-pill').textContent));
    assert.match(await page.textContent('#port-label'), /AnoleX 3030 Pro|ttyUSB0/);
    assert.equal(await page.isVisible('#dro'), true);
    assertNoErrors(page);
});

test('[CON-05] with Connect automatically, the last port opens on load', async () => {
    const page = await env.open({ hash: 'machine' });
    assert.match(await page.textContent('#state-pill'), /Idle/);
    assert.equal(await page.isVisible('#dro'), true);
});

test('[CON-07] Disconnect goes back to the connect screen', async () => {
    const page = await env.open({ hash: 'settings' });
    await page.click('#settings-disconnect');
    await until(page, () => !document.querySelector('#connect-button')?.closest('[hidden]') && document.querySelector('#connect-button')?.offsetParent !== null);
    const closed = await page.evaluate(() => (window.__cmds || []).length === 0);
    assert.ok(closed, 'Disconnect sends no machine command');
});

test('[CON-09] a lost port offers Reconnect and Disconnect', async () => {
    const page = await env.open({ query: 'mock=lost' });
    await until(page, () => /lost/i.test(document.querySelector('#state-pill').textContent));
    assert.equal(await page.isVisible('#reconnect-button'), true);
    assert.equal(await page.isVisible('#lost-disconnect-button'), true);
});

test('[HDR-01] the header shows state, port, Reset and Full screen', async () => {
    const page = await env.open();
    assert.match(await page.textContent('#state-pill'), /Idle/);
    assert.match(await page.textContent('#port-label'), /\S/);
    assert.equal(await page.isVisible('#header-reset'), true);
    assert.equal(await page.isVisible('#header-fullscreen'), true);
    assert.equal(await page.isVisible('#header-unlock'), false);
});

test('[HDR-03] in alarm: Unlock shows, jogging is off, Home stays on', async () => {
    const page = await env.open({ query: 'mock=alarm' });
    await until(page, () => /Alarm/.test(document.querySelector('#state-pill').textContent));
    assert.equal(await page.isVisible('#header-unlock'), true);
    assert.equal(await page.isDisabled('[data-jog="X+"]'), true);
    assert.equal(await page.isEnabled('#home-button'), true);
});

test('[HDR-04] Unlock clears the alarm', async () => {
    const page = await env.open({ query: 'mock=alarm' });
    await until(page, () => /Alarm/.test(document.querySelector('#state-pill').textContent));
    await page.click('#header-unlock');
    await until(page, () => /Idle/.test(document.querySelector('#state-pill').textContent));
    assert.equal(await page.isEnabled('[data-jog="X+"]'), true);
    assert.ok((await page.evaluate(() => window.__commands)).includes('unlock'));
});

test('[LAY-01] on a tablet, jogging and the run card are side by side', async () => {
    const page = await env.open({ viewport: TABLET, hash: 'machine' });
    const dro = await page.locator('#dro').boundingBox();
    const run = await page.locator('#run-toolpath').boundingBox();
    assert.ok(dro && run, 'both visible');
    assert.ok(run.x > dro.x + dro.width / 2, 'the run card is to the right');
    const overflow = await page.evaluate(() => document.scrollingElement.scrollHeight > innerHeight + 1);
    assert.equal(overflow, false, 'no page scrolling');
});

test('[LAY-02] on a phone, tabs at the bottom, Jog and Run apart', async () => {
    const page = await env.open({ viewport: PHONE, hash: 'jog' });
    const tabs = await page.$$eval('.tabbar a[data-tab]', (as) => as.filter((a) => a.offsetParent).map((a) => a.dataset.tab));
    for (const tab of ['jog', 'run', 'mdi', 'files', 'probe']) {
        assert.ok(tabs.includes(tab), `tab ${tab}`);
    }
    const bar = await page.locator('.tabbar').boundingBox();
    assert.ok(bar.y > PHONE.height / 2, 'the tab bar is at the bottom');
    assert.equal(await page.isVisible('#dro'), true);
    assert.equal(await page.isVisible('#run-start'), false);
    await page.click('.tabbar a[data-tab=run]');
    await until(page, () => document.querySelector('#run-toolpath')?.offsetParent !== null);
    assert.equal(await page.isVisible('#dro'), false);
    assertNoErrors(page);
});
