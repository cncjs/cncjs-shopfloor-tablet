/*
 * End-to-end tests: finding cncjs when the tablet is mounted deeper or sits
 * behind a prefix. Each test name starts with its case ID in
 * docs/testing/test-plan.md.
 */

import { after, before, test } from 'node:test';
import { setup, assert, assertNoErrors, until, waitForSent } from './helpers.mjs';

let usual, deep, proxied;
before(async () => {
    usual = await setup();
    // cncjs at the top, the tablet deeper; unknown paths answer with HTML, as some servers do.
    deep = await setup({ mount: '/ui/tablet/', htmlFallback: true });
    // A reverse proxy that puts everything under /cnc/.
    proxied = await setup({ prefix: '/cnc' });
});
after(() => Promise.all([usual.teardown(), deep.teardown(), proxied.teardown()]));

const socketPath = (page) => page.evaluate(() => window.__ioOptions[0]?.path);
const fullUiLink = (page) => page.getAttribute('#full-cncjs-link', 'href');

/** Checks that the tablet works there: files are listed and MDI answers. */
async function worksThere(page) {
    await page.click('.tabbar a[data-tab=files], a[data-tab=files]');
    await until(page, () => [...document.querySelectorAll('#files-list .file-name')].some((e) => e.textContent.trim() === 'two-tools.nc'));
    await page.click('a[data-tab=mdi]');
    await until(page, () => document.querySelectorAll('#mdi-macros .btn').length > 0);
    await page.fill('#mdi-input', '$G');
    await page.press('#mdi-input', 'Enter');
    await waitForSent(page, /^\$G$/);
    await until(page, () => document.querySelector('#mdi-console').textContent.includes('[GC:'));
    assertNoErrors(page);
}

test('[ROOT-01] the usual /tablet/ mount: Socket.IO and the links at the top', async () => {
    const page = await usual.open({ hash: 'machine' });
    assert.equal(await socketPath(page), '/socket.io');
    assert.equal(await fullUiLink(page), '/');
    await worksThere(page);
});

test('[ROOT-02] a deeper mount finds cncjs at the top', async () => {
    const page = await deep.open({ hash: 'machine' });
    assert.match(page.url(), /\/ui\/tablet\//);
    assert.equal(await socketPath(page), '/socket.io');
    assert.equal(await fullUiLink(page), '/');
    await worksThere(page);
});

test('[ROOT-03] behind a /cnc/ prefix, everything goes below it', async () => {
    const page = await proxied.open({ hash: 'machine' });
    assert.match(page.url(), /\/cnc\/tablet\//);
    assert.equal(await socketPath(page), '/cnc/socket.io');
    assert.equal(await fullUiLink(page), '/cnc/');
    await worksThere(page);
});

test('[ROOT-05] ?root= is kept on the device until ?root=auto', async () => {
    const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('cncjs-shopfloor-tablet')).cncRoot);
    const page = await proxied.open({ hash: 'machine', query: 'root=cnc' });
    assert.equal(await saved(page), '/cnc/');
    await page.goto(proxied.server.tabletUrl + '#/machine');
    await until(page, () => /Idle/.test(document.querySelector('#state-pill').textContent));
    assert.equal(await saved(page), '/cnc/', 'kept without the query');
    await page.goto(proxied.server.tabletUrl + '?root=auto#/machine');
    await until(page, () => /Idle/.test(document.querySelector('#state-pill').textContent));
    assert.equal(await saved(page), '');
    assert.equal(await socketPath(page), '/cnc/socket.io', 'found again by itself');
});
