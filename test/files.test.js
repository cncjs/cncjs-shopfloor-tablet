import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinPath, parentPath, pathSegments, pathCrumbs, planUploads, listNames, arrangeEntries, formatSize, formatDate, loadAvailability } from '../src/js/files.js';

test('paths are relative to the watch folder', () => {
    assert.equal(joinPath('', 'a.nc'), 'a.nc');
    assert.equal(joinPath('pcb/top', 'a.nc'), 'pcb/top/a.nc');
    assert.equal(parentPath('pcb/top'), 'pcb');
    assert.equal(parentPath('pcb'), '');
    assert.deepEqual(pathSegments('pcb/top'), ['pcb', 'top']);
    assert.deepEqual(pathSegments(''), []);
});

test('folders come first, hidden files are left out, files sort by date or name', () => {
    const entries = [
        { name: 'b.nc', type: 'f', mtime: '2026-12-01T10:00:00Z' },
        { name: 'a10.nc', type: 'f', mtime: '2026-12-03T10:00:00Z' },
        { name: 'a9.nc', type: 'f', mtime: '2026-12-02T10:00:00Z' },
        { name: 'zeta', type: 'd' },
        { name: 'Alpha', type: 'd' },
        { name: '.a.nc.123.tmp', type: 'f' },
        { name: 'link', type: 'l' }
    ];
    assert.deepEqual(arrangeEntries(entries).map((e) => e.name), ['Alpha', 'zeta', 'a10.nc', 'a9.nc', 'b.nc']);
    assert.deepEqual(arrangeEntries(entries, { sort: 'name' }).map((e) => e.name), ['Alpha', 'zeta', 'a9.nc', 'a10.nc', 'b.nc']);
    assert.deepEqual(arrangeEntries(entries, { filter: ' A1 ' }).map((e) => e.name), ['Alpha', 'zeta', 'a10.nc'], 'folders stay while filtering');
});

test('sizes and dates read naturally', () => {
    assert.equal(formatSize(512), '512 B');
    assert.equal(formatSize(38 * 1024), '38 KB');
    assert.equal(formatSize(1.2 * 1024 * 1024), '1.2 MB');
    assert.equal(formatSize(undefined), '');
    const now = new Date(2026, 11, 20, 15, 0);
    assert.match(formatDate(new Date(2026, 11, 20, 9, 5), now), /^today /);
    assert.match(formatDate(new Date(2026, 11, 19, 9, 5), now), /^yesterday /);
    assert.doesNotMatch(formatDate(new Date(2026, 10, 28), now), /2026/);
    assert.match(formatDate(new Date(2025, 10, 28), now), /2025/);
    assert.equal(formatDate('nonsense', now), '');
});

test('loading is refused during a job, since cncjs would stop it', () => {
    assert.equal(loadAvailability({ connected: true, workflow: 'idle' }).canLoad, true);
    assert.equal(loadAvailability({ connected: true, workflow: 'paused' }).canLoad, false);
    assert.equal(loadAvailability({ connected: false, workflow: 'idle' }).canLoad, false);
});

test('the folder path starts at ./ and every part opens its folder', () => {
    assert.deepEqual(pathCrumbs(''), [{ label: './', path: '' }]);
    assert.deepEqual(pathCrumbs('jobs'), [{ label: './', path: '' }, { label: 'jobs', path: 'jobs' }]);
    assert.deepEqual(pathCrumbs('jobs/2026/pcb'), [
        { label: './', path: '' },
        { label: 'jobs/', path: 'jobs' },
        { label: '2026/', path: 'jobs/2026' },
        { label: 'pcb', path: 'jobs/2026/pcb' }
    ]);
});

test('files chosen for upload split into new ones and ones already there', () => {
    const top = [{ type: 'f', name: 'a.nc' }, { type: 'd', name: 'b.nc' }, { type: 'f', name: 'c.nc' }];
    assert.deepEqual(planUploads(['c.nc', 'b.nc', 'd.nc', 'a.nc'], top), { existing: ['c.nc', 'a.nc'], fresh: ['b.nc', 'd.nc'] });
    assert.deepEqual(planUploads(['x.nc'], undefined), { existing: [], fresh: ['x.nc'] });
    assert.equal(listNames(['a', 'b']), 'a, b');
    assert.equal(listNames(['1', '2', '3', '4', '5', '6', '7']), '1, 2, 3, 4, 5 …');
});
