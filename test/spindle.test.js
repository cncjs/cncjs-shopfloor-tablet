import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readSpindleSpeed, spindleAvailability, spindleCommands, spindleControls, spindleSliderRange, spindleSpeedCommands, spindleState } from '../src/js/spindle.js';

test('the spindle and coolant state comes from the modal state', () => {
    assert.deepEqual(spindleState({ modal: { spindle: 'M3', coolant: 'M8' }, spindle: 12000 }),
        { on: true, direction: 'cw', speed: 12000, flood: true, mist: false });
    assert.deepEqual(spindleState({ modal: { spindle: 'M5', coolant: ['M7', 'M8'] }, spindle: 0 }),
        { on: false, direction: '', speed: 0, flood: true, mist: true });
    assert.equal(spindleState({ modal: { spindle: 'M4' } }).direction, 'ccw');
    assert.equal(spindleState(undefined).on, false);
});

test('[SPN-09] nothing is sent during a job, in alarm or while the machine is busy', () => {
    const idle = { workflow: 'idle', activeState: 'Idle', connected: true };
    assert.equal(spindleAvailability(idle).allowed, true);
    assert.equal(spindleAvailability({ ...idle, activeState: '' }).allowed, true, 'Marlin reports no state');
    for (const blocked of [
        { ...idle, connected: false },
        { ...idle, workflow: 'running', activeState: 'Run' },
        { ...idle, workflow: 'paused', activeState: 'Hold' },
        { ...idle, activeState: 'Alarm' },
        { ...idle, activeState: 'Jog' },
        { ...idle, activeState: 'Hold' },
        { ...idle, activeState: 'Door' },
    ]) {
        const result = spindleAvailability(blocked);
        assert.equal(result.allowed, false, JSON.stringify(blocked));
        assert.ok(result.reason.length > 0);
    }
    assert.match(spindleAvailability({ ...idle, workflow: 'paused' }).reason, /resumes/);
});

test('the speed must be above 0 and within $30', () => {
    assert.deepEqual(readSpindleSpeed('12000', 24000), { speed: 12000, problem: '' });
    assert.deepEqual(readSpindleSpeed('8000.4', 0), { speed: 8000, problem: '' });
    assert.equal(readSpindleSpeed('', 24000).speed, null);
    assert.equal(readSpindleSpeed('0', 24000).speed, null);
    assert.equal(readSpindleSpeed('abc', 24000).speed, null);
    assert.match(readSpindleSpeed('30000', 24000).problem, /24000 rpm/);
});

test('each button sends its M code', () => {
    assert.deepEqual(spindleCommands('start', 12000), ['M3 S12000']);
    assert.deepEqual(spindleCommands('stop'), ['M5']);
    assert.deepEqual(spindleCommands('flood'), ['M8']);
    assert.deepEqual(spindleCommands('mist'), ['M7']);
    assert.deepEqual(spindleCommands('coolantOff'), ['M9']);
    assert.deepEqual(spindleCommands('other'), []);
});

test('[SPN-06] only the buttons that change something are on', () => {
    const off = spindleState({ modal: { spindle: 'M5', coolant: 'M9' } });
    const running = spindleState({ modal: { spindle: 'M3', coolant: 'M8' }, spindle: 12000 });
    assert.deepEqual(spindleControls(off, true),
        { start: true, stop: false, liveSpeed: false, flood: true, mist: true, coolantOff: false });
    assert.deepEqual(spindleControls(running, true),
        { start: false, stop: true, liveSpeed: true, flood: false, mist: true, coolantOff: true });
    const both = spindleState({ modal: { spindle: 'M5', coolant: ['M7', 'M8'] } });
    assert.deepEqual(spindleControls(both, true),
        { start: true, stop: false, liveSpeed: false, flood: false, mist: false, coolantOff: true });
    assert.ok(Object.values(spindleControls(running, false)).every((v) => v === false), 'all off when not allowed');
});

test('[SPN-11] the speed slider spans $31 to $30, else up to 24000 or a higher known speed', () => {
    assert.deepEqual(spindleSliderRange(24000, 0), { min: 100, max: 24000, step: 100 });
    assert.deepEqual(spindleSliderRange(24000, 6000), { min: 6000, max: 24000, step: 100 });
    assert.deepEqual(spindleSliderRange(1000, 0), { min: 10, max: 1000, step: 10 });
    assert.deepEqual(spindleSliderRange(0, 0, [12000]), { min: 100, max: 24000, step: 100 });
    assert.deepEqual(spindleSliderRange(0, 0, [30000, NaN]), { min: 100, max: 30000, step: 100 });
});

test('a new speed keeps the direction the spindle runs in', () => {
    assert.deepEqual(spindleSpeedCommands({ on: true, direction: 'cw' }, 15000), ['M3 S15000']);
    assert.deepEqual(spindleSpeedCommands({ on: true, direction: 'ccw' }, 8000.4), ['M4 S8000']);
    assert.deepEqual(spindleSpeedCommands({ on: false, direction: '' }, 8000), []);
});
