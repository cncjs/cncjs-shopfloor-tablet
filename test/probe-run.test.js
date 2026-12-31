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

test('[PRB-04] probing may start only when the machine is ready', () => {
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

test('[PRB-03] a probe that needs a connection test waits for a touch', () => {
    assert.match(checkReadiness({ ...ready, profile: plate }).blocking[0], /touch the plate to the tool/);
    assert.deepEqual(checkReadiness({ ...ready, profile: plate, tapSeen: true }).blocking, []);
    const needle = normalizeProfile({ kind: 'needle', checkContinuity: true, conductiveOnly: true });
    const result = checkReadiness({ ...ready, profile: needle, tapSeen: true });
    assert.deepEqual(result.blocking, []);
    assert.match(result.notes[0], /metal/);
});

import { createRunTracker, isSentLine, writtenLinePattern } from '../src/js/probe/run.js';
import { toGcode } from '../src/js/probe/grbl-dialect.js';

test('written lines are matched with their expressions filled in', () => {
    assert.equal(isSentLine('; comment'), false);
    assert.equal(isSentLine('%global.x=1'), false);
    assert.equal(isSentLine('G21'), true);
    const pattern = writtenLinePattern('G10 L2 P1 X[global.probe_cx-1] Y[global.probe_cy+1]');
    assert.ok(pattern.test('G10 L2 P1 X-101.5 Y-49'));
    assert.ok(pattern.test('G10 L2 P1 XNaN YNaN'));
    assert.equal(pattern.test('G10 L2 P2 X-101.5 Y-49'), false);
    assert.ok(writtenLinePattern('G91 G38.2 Z-15 F100').test('G91 G38.2 Z-15 F100'));
});

// Plays a run: each of the run's lines is written and answered, with the
// given contacts for the probes; extra lets another device write in between.
function play(tracker, lines, contacts, { extra = {} } = {}) {
    let probe = 0;
    lines.filter(isSentLine).forEach((line, i) => {
        const written = line.replace(/\[[^\]]*\]/g, '-1.5');
        tracker.write(written);
        if (extra[i]) {
            tracker.write(extra[i].line);
        }
        if (/G38\.2/.test(line)) {
            const c = contacts[probe++];
            tracker.read(`[PRB:${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)}:1]`);
        }
        tracker.read('ok');
        if (extra[i]) {
            tracker.read(extra[i].reply);
        }
    });
}

test('a run is done when all its lines are answered, and progress follows the oks', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }));
    const tracker = createRunTracker(lines);
    assert.equal(tracker.state().done, false);
    tracker.write('G21');
    tracker.read('ok');
    assert.equal(tracker.state().acknowledgedLines, lines.indexOf('G21') + 1);
    play(tracker, lines.slice(lines.indexOf('G21') + 1), [{ x: 0, y: 0, z: -60.1 }, { x: 0, y: 0, z: -60 }]);
    const state = tracker.state();
    assert.equal(state.done, true);
    assert.equal(state.failed, '');
    assert.equal(state.contacts.length, 2);
    assert.equal(state.acknowledgedLines, lines.length);
});

test('an error for another device\'s line does not stop the run, one for its own line does', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }));
    const contacts = [{ x: 0, y: 0, z: -60.1 }, { x: 0, y: 0, z: -60 }];
    const other = createRunTracker(lines);
    play(other, lines, contacts, { extra: { 1: { line: 'G1 X10', reply: 'error:22' } } });
    assert.equal(other.state().failed, '');
    assert.equal(other.state().done, true);

    const own = createRunTracker(lines);
    own.write('G21');
    own.read('error:20');
    assert.match(own.state().failed, /refused "G21" \(error:20\)/);
    assert.equal(own.state().done, true);
});

test('replies to lines written before the run are not taken for the run\'s', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }));
    const tracker = createRunTracker(lines, { pendingBefore: 1 });
    tracker.write('G21');
    tracker.read('error:9');   // answers the earlier line
    tracker.read('ok');        // answers G21
    assert.equal(tracker.state().failed, '');
    assert.equal(tracker.state().acknowledgedLines, lines.indexOf('G21') + 1);
});

test('[PRB-14] an alarm or a failed probe stops the run, whoever caused it', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }));
    const alarm = createRunTracker(lines);
    alarm.read('ALARM:4');
    assert.equal(alarm.state().failed, 'ALARM:4');
    const miss = createRunTracker(lines);
    miss.read('[PRB:0.000,0.000,0.000:0]');
    assert.match(miss.state().failed, /no contact/);
});

import { STOP_HOLD_TIMEOUT, stopStep } from '../src/js/probe/run.js';
import { restoreModalLine } from '../src/js/probe/grbl-dialect.js';

test('Stop resets only once the axes stand still', () => {
    const grbl = (activeState, subState) => normalizeControllerState('Grbl', { status: { activeState, subState } });
    assert.equal(stopStep(grbl('Hold', 0)), 'reset');
    assert.equal(stopStep(grbl('Idle', 0)), 'reset');
    assert.equal(stopStep(grbl('Hold', 1)), 'wait');
    assert.equal(stopStep(grbl('Run', 0)), 'wait');
    assert.equal(stopStep(grbl('Jog', 0)), 'wait');
    assert.equal(stopStep(grbl('Alarm', 0)), 'none');
    assert.equal(stopStep(grbl('Door', 0)), 'none');
    assert.equal(stopStep({ activeState: 'Hold', subState: null }), 'wait');
    assert.ok(STOP_HOLD_TIMEOUT >= 1000);
});

test('the modal state is put back after the reset', () => {
    assert.equal(restoreModalLine({ distance: 'G90', units: 'G21', wcs: 'G55' }), 'G90 G21 G55');
    assert.equal(restoreModalLine({ distance: 'G91', units: 'G20', wcs: 'G54' }), 'G91 G20 G54');
    assert.equal(restoreModalLine({}), 'G90 G21');
});

test('[PRB-15] a run waits for a contact reported after the ok, and fails if none comes', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }));
    // A controller that answers each line at once and reports the contact later.
    const late = createRunTracker(lines);
    lines.filter(isSentLine).forEach((line) => {
        late.write(line.replace(/\[[^\]]*\]/g, '-1.5'));
        late.read('ok');
    });
    let state = late.state();
    assert.equal(state.allAnswered, true);
    assert.equal(state.missingContacts, 2);
    assert.equal(state.done, false, 'not done without the contacts');
    late.read('[PRB:0.000,0.000,-60.100:1]');
    late.read('[PRB:0.000,0.000,-60.000:1]');
    state = late.state();
    assert.equal(state.done, true);
    assert.equal(state.failed, '');
    assert.equal(state.contacts.length, 2);

    // One that never reports the second contact: given up once the machine stops.
    const missing = createRunTracker(lines);
    lines.filter(isSentLine).forEach((line) => {
        missing.write(line.replace(/\[[^\]]*\]/g, '-1.5'));
        missing.read('ok');
    });
    missing.read('[PRB:0.000,0.000,-60.100:1]');
    assert.equal(missing.state().missingContacts, 1);
    missing.giveUpOnReports();
    assert.equal(missing.state().done, true);
    assert.equal(missing.state().failed, 'the probe found no contact');
});

test('giving up changes nothing once every contact was reported', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }));
    const tracker = createRunTracker(lines);
    play(tracker, lines, [{ x: 0, y: 0, z: -60.1 }, { x: 0, y: 0, z: -60 }]);
    tracker.giveUpOnReports();
    assert.equal(tracker.state().failed, '');
    assert.equal(tracker.state().done, true);
});
