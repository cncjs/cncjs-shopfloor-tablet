import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_JOB, normalizeJob } from '../src/js/probe/job.js';

test('no saved choices give the defaults', () => {
    for (const saved of [undefined, null, 'x', 42, []]) {
        assert.deepEqual(normalizeJob(saved), { ...DEFAULT_JOB, setOrigin: { ...DEFAULT_JOB.setOrigin } });
    }
});

test('saved choices come back', () => {
    const saved = {
        profileId: 'p3d', operation: 'corner', edge: 'back', corner: 'back-right', inside: true,
        offset: 12.7, axes: 'X', diameter: 25.4, pocketSize: 50, toolDiameter: 3.175, wcs: 'G55',
        setOrigin: { z: false, edge: true, corner: false, bore: true },
    };
    assert.deepEqual(normalizeJob(saved), saved);
    assert.deepEqual(normalizeJob(JSON.parse(JSON.stringify(saved))), saved);
});

test('what does not fit falls back to the default, field by field', () => {
    const job = normalizeJob({
        operation: 'boss', edge: 'top', corner: 'middle', inside: 'yes', offset: -1, axes: 'Z',
        diameter: null, pocketSize: 'wide', toolDiameter: 0, wcs: 'G53', profileId: 7,
        setOrigin: { z: 'no', bore: true },
    });
    assert.equal(job.operation, 'z');
    assert.equal(job.edge, 'left');
    assert.equal(job.corner, 'front-left');
    assert.equal(job.inside, false);
    assert.equal(job.offset, 10);
    assert.equal(job.axes, 'XY');
    assert.equal(job.diameter, 20);
    assert.equal(job.pocketSize, 40);
    assert.equal(job.toolDiameter, 6);
    assert.equal(job.wcs, '');
    assert.equal(job.profileId, '');
    assert.deepEqual(job.setOrigin, { z: true, edge: true, corner: true, bore: true });
});
