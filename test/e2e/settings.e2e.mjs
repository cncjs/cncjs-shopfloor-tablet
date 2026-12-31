/*
 * End-to-end tests: settings, languages, and a tour of every tab without
 * errors. Each test name starts with its case ID in docs/testing/test-plan.md.
 */

import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { setup, assert, assertNoErrors, until, PHONE, TABLET } from './helpers.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));

let env;
before(async () => { env = await setup({ colorMode: 'dark' }); });
after(() => env.teardown());

const mode = (page) => page.evaluate(() => document.documentElement.getAttribute('data-color-mode'));

test('[SET-01] color mode: Follow cncjs, Light, Dark, Auto', async () => {
    // The mock's cncjs is set to dark; the device to light.
    const page = await env.open({ hash: 'settings', colorScheme: 'light' });
    await until(page, () => document.documentElement.getAttribute('data-color-mode') === 'dark');
    await page.click('#color-mode-seg button:text-is("Light")');
    assert.equal(await mode(page), 'light');
    await page.click('#color-mode-seg button:text-is("Dark")');
    assert.equal(await mode(page), 'dark');
    await page.click('#color-mode-seg button:text-is("Auto")');
    assert.equal(await mode(page), 'light', 'Auto follows the device');
    await page.reload();
    await until(page, () => document.documentElement.getAttribute('data-color-mode') === 'light');
    assertNoErrors(page);
});

test('[SET-05] choosing Deutsch reloads the page in German', async () => {
    const page = await env.open({ hash: 'settings' });
    await Promise.all([page.waitForEvent('load'), page.selectOption('#settings-language', 'de')]);
    await until(page, () => document.documentElement.lang === 'de' || /Einstellungen/.test(document.body.textContent));
    assert.match(await page.textContent('body'), /Einstellungen/);
    await Promise.all([page.waitForEvent('load'), page.selectOption('#settings-language', 'auto')]);
    await until(page, () => /Settings/.test(document.body.textContent) && !/Einstellungen/.test(document.body.textContent));
    assertNoErrors(page);
});

test('[SET-08] the version is the package version', async () => {
    const page = await env.open({ hash: 'settings' });
    assert.match(await page.textContent('#app-version'), new RegExp(pkg.version.replace(/\./g, '\\.')));
});

test('[UX-04] every tab opens without errors, on a tablet and a phone', async () => {
    for (const [viewport, tabs] of [[TABLET, ['machine', 'mdi', 'files', 'probe', 'settings']], [PHONE, ['jog', 'run', 'mdi', 'files', 'probe', 'settings']]]) {
        for (const colorScheme of ['light', 'dark']) {
            const page = await env.open({ viewport, colorScheme, hash: tabs[0] });
            for (const tab of tabs) {
                await page.evaluate((t) => { location.hash = '#/' + t; }, tab);
                await until(page, (t) => [...document.querySelectorAll('[data-panel]')].some((p) => !p.hidden && (p.dataset.panel === t || (t === 'machine' && p.dataset.panel === 'jog'))), tab);
                await page.waitForTimeout(150);
            }
            assertNoErrors(page);
        }
    }
});
