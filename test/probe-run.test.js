import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkReadiness, contactInMm, countProbes, isProbeInputActive, parseProbeReport } from '../src/js/probe/run.js';
import { buildPlan } from '../src/js/probe/operations.js';
import { normalizeProfile } from '../src/js/probe/profiles.js';
import { normalizeControllerState } from '../src/js/controller-state.js';

const plate = normalizeProfile({ kind: 'plate', checkContinuity: true, thickness: 20 });
const probe3d = normalizeProfile({ kind: 'probe3d', tipDiameter: 2 });
const ready = {
    controllerType: 'Grbl', connected: true, workflow: 'idle', activeState: 'Idle',
    spindle: 'M5', probeInput: false, profile: probe3d, tapSeen: false, planProblems: [],
};

test('probe reports are read, with any number of axes', () => {
    assert.deepEqual(parseProbeReport('[PRB:-10.000,-5.500,-62.415:1]'), { x: -10, y: -5.5, z: -62.415, ok: true });
    assert.deepEqual(parseProbeReport('[PRB:1.000,2.000,3.000,45.000:0]'), { x: 1, y: 2, z: 3, ok: false });
    assert.equal(parseProbeReport('[G54:0.000,0.000,0.000]'), null);
    assert.equal(parseProbeReport('ok'), null);
    assert.deepEqual(contactInMm({ x: 1, y: -2, z: 0.5 }, true), { x: 25.4, y: -50.8, z: 12.7 });
});

test('each touch counts, fast and slow passes alike', () => {
    assert.equal(countProbes(buildPlan('z', probe3d, { wcs: 'G54' })), 2);
    assert.equal(countProbes(buildPlan('bore', probe3d, { wcs: 'G54', axes: 'XY', diameter: 20 })), 8);
});

test('the probe input is read from Grbl\'s Pn: field', () => {
    assert.equal(isProbeInputActive(normalizeControllerState('Grbl', { status: { pinState: 'PZ' } })), true);
    assert.equal(isProbeInputActive(normalizeControllerState('Grbl', { status: { pinState: '' } })), false);
    assert.equal(isProbeInputActive(normalizeControllerState('Grbl', { status: {} })), false);
    assert.equal(isProbeInputActive(normalizeControllerState('Marlin', {})), false);
});

test('probing may start only when the machine is ready', () => {
    assert.deepEqual(checkReadiness(ready), { blocking: [], notes: [] });
    assert.match(checkReadiness({ ...ready, connected: false }).blocking[0], /Connect/);
    assert.match(checkReadiness({ ...ready, controllerType: 'Marlin' }).blocking[0], /Grbl for now; this machine runs Marlin/);
    assert.match(checkReadiness({ ...ready, workflow: 'paused' }).blocking[0], /job/);
    assert.match(checkReadiness({ ...ready, activeState: 'Alarm' }).blocking[0], /not idle \(Alarm\)/);
    assert.match(checkReadiness({ ...ready, spindle: 'M3' }).blocking[0], /spindle/);
    assert.match(checkReadiness({ ...ready, probeInput: true }).blocking[0], /active already/);
    assert.match(checkReadiness({ ...ready, profile: null }).blocking[0], /Choose a probe/);
    assert.deepEqual(checkReadiness({ ...ready, planProblems: ['Choose an edge.'] }).blocking, ['Choose an edge.']);
});

test('a probe that needs a connection test waits for a touch', () => {
    assert.match(checkReadiness({ ...ready, profile: plate }).blocking[0], /touch the plate to the tool/);
    assert.deepEqual(checkReadiness({ ...ready, profile: plate, tapSeen: true }).blocking, []);
    const needle = normalizeProfile({ kind: 'needle', checkContinuity: true, conductiveOnly: true });
    const result = checkReadiness({ ...ready, profile: needle, tapSeen: true });
    assert.deepEqual(result.blocking, []);
    assert.match(result.notes[0], /metal/);
});
