import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readSpindleSpeed, spindleAvailability, spindleCommands, spindleState } from '../src/js/spindle.js';

test('the spindle and coolant state comes from the modal state', () => {
    assert.deepEqual(spindleState({ modal: { spindle: 'M3', coolant: 'M8' }, spindle: 12000 }),
        { on: true, direction: 'cw', speed: 12000, flood: true, mist: false });
    assert.deepEqual(spindleState({ modal: { spindle: 'M5', coolant: ['M7', 'M8'] }, spindle: 0 }),
        { on: false, direction: '', speed: 0, flood: true, mist: true });
    assert.equal(spindleState({ modal: { spindle: 'M4' } }).direction, 'ccw');
    assert.equal(spindleState(undefined).on, false);
});

test('nothing is sent during a job, in alarm or while the machine is busy', () => {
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
