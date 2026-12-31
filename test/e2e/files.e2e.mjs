/*
 * End-to-end tests: the Files tab, loading and uploading.
 * Each test name starts with its case ID in docs/testing/test-plan.md.
 *
 * The watch folder (fixtures/watch, copied for each test file) has:
 *   fixtures/clamp-a.nc, jobs/2026/pcb/pcb-drill.nc, short-air-cut.nc, two-tools.nc
 */

import { after, before, test } from 'node:test';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { setup, assert, assertNoErrors, until, confirmOpen, PHONE } from './helpers.mjs';

let env;
before(async () => { env = await setup(); });
after(() => env.teardown());

const names = (page) => page.$$eval('#files-list .file-name', (els) => els.map((e) => e.textContent.trim()));
const listed = (page, name) => until(page, (n) => [...document.querySelectorAll('#files-list .file-name')].some((e) => e.textContent.trim() === n), name);

test('[FIL-01] the watch folder is listed, folders first', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'two-tools.nc');
    const list = await names(page);
    assert.deepEqual(list.slice(0, 2).sort(), ['fixtures', 'jobs']);
    assert.ok(list.includes('short-air-cut.nc'));
    assertNoErrors(page);
});

test('[FIL-02] folders open; the path parts, the up arrow and ./ go back', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'jobs');
    await page.click('.file-row:has-text("jobs")');
    await listed(page, '2026');
    await page.click('.file-row:has-text("2026")');
    await listed(page, 'pcb');
    assert.match((await page.textContent('#files-path')).replace(/\s+/g, ''), /\.\/jobs\/?2026/);
    await page.click('#files-path >> text=jobs');
    await listed(page, '2026');
    await page.click('#files-up');
    await listed(page, 'two-tools.nc');
    await page.click('.file-row:has-text("fixtures")');
    await listed(page, 'clamp-a.nc');
    await page.click('#files-path >> text=./');
    await listed(page, 'two-tools.nc');
});

test('[FIL-03] the filter narrows the files, ignoring case; folders stay', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'two-tools.nc');
    await page.fill('#files-filter', 'TWO');
    await until(page, () => !document.querySelector('#files-list').textContent.includes('short-air-cut'));
    assert.deepEqual(await names(page), ['fixtures', 'jobs', 'two-tools.nc']);
});

test('[FIL-04] Name sorts by name', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'two-tools.nc');
    await page.click('#files-sort button:text("Name")');
    const files = (await names(page)).slice(2);
    assert.deepEqual(files, [...files].sort((a, b) => a.localeCompare(b)));
});

test('[FIL-06] Load loads the program and goes to the Machine tab', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'short-air-cut.nc');
    await page.click('.file-row:has-text("short-air-cut.nc")');
    await page.click('.file-actions .btn');
    await until(page, () => (window.__cmds || []).some((c) => c[0] === 'watchdir:load' && c[1] === 'short-air-cut.nc'));
    await until(page, () => /machine|run/.test(location.hash));
    await until(page, () => /short-air-cut/.test(document.querySelector('#run-name')?.textContent));
    assertNoErrors(page);
});

test('[FIL-08] the last folder is remembered; a deleted one falls back to the top', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'fixtures');
    await page.click('.file-row:has-text("fixtures")');
    await listed(page, 'clamp-a.nc');
    await page.reload();
    await listed(page, 'clamp-a.nc');
    rmSync(join(env.server.watchDir, 'fixtures'), { recursive: true });
    await page.reload();
    await listed(page, 'two-tools.nc');
    assert.equal((await names(page)).includes('fixtures'), false);
});

test('[UPL-01] an uploaded file is listed at once', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'two-tools.nc');
    await page.setInputFiles('#files-upload', [{ name: 'new-part.nc', mimeType: 'text/plain', buffer: Buffer.from('G0 X1\nG0 X2\n') }]);
    // The mock lists uploads only after 3 s, like cncjs; the tablet shows it before that.
    await listed(page, 'new-part.nc');
    assertNoErrors(page);
});

test('[UPL-02] files that are there: Replace or Cancel for one, Replace them or Skip them for several', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'two-tools.nc');
    await page.setInputFiles('#files-upload', [{ name: 'two-tools.nc', mimeType: 'text/plain', buffer: Buffer.from('G0 X9\n') }]);
    await until(page, () => document.querySelector('#confirm-dialog')?.open);
    assert.match(await page.textContent('#confirm-ok'), /Replace/);
    await page.click('#confirm-cancel');
    // The tablet takes one upload at a time; let the cancelled one finish first.
    await until(page, () => !document.querySelector('#confirm-dialog').open);
    await page.waitForTimeout(300);
    await page.setInputFiles('#files-upload', [
        { name: 'two-tools.nc', mimeType: 'text/plain', buffer: Buffer.from('G0 X9\n') },
        { name: 'fresh-part.nc', mimeType: 'text/plain', buffer: Buffer.from('G0 X1\n') }
    ]);
    await until(page, () => document.querySelector('#confirm-dialog')?.open);
    assert.match(await page.textContent('#confirm-ok'), /Replace them/);
    assert.match(await page.textContent('#confirm-cancel'), /Skip them/);
    await page.click('#confirm-cancel');
    // Skip: only the new file goes.
    await listed(page, 'fresh-part.nc');
    assert.equal(await confirmOpen(page), false);
});

test('[UPL-03] when one upload fails, the rest still go and it is named', async () => {
    const page = await env.open({ hash: 'files' });
    await listed(page, 'two-tools.nc');
    await page.setInputFiles('#files-upload', [
        { name: 'part-a.nc', mimeType: 'text/plain', buffer: Buffer.from('G0 X1\n') },
        { name: 'part-fail.nc', mimeType: 'text/plain', buffer: Buffer.from('G0 X1\n') },
        { name: 'part-c.nc', mimeType: 'text/plain', buffer: Buffer.from('G0 X1\n') }
    ]);
    await listed(page, 'part-a.nc');
    await listed(page, 'part-c.nc');
    await until(page, () => /part-fail\.nc/.test(document.querySelector('#files-message')?.textContent));
    assert.equal((await names(page)).includes('part-fail.nc'), false);
});

test('[UPL-04] inside a folder, the button reads Upload to top', async () => {
    const page = await env.open({ hash: 'files', viewport: PHONE });
    await listed(page, 'jobs');
    await page.click('.file-row:has-text("jobs")');
    await listed(page, '2026');
    await until(page, () => /top/i.test(document.querySelector('#files-upload-button')?.getAttribute('aria-label') + document.querySelector('#files-upload-button')?.textContent + document.querySelector('#files-upload-label')?.textContent));
});
