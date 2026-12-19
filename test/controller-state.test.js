import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeControllerState, toPosition, ACTIVE_STATE } from '../src/js/controller-state.js';

test('Grbl state is normalized with positions, modal state and overrides', () => {
    const state = normalizeControllerState('Grbl', {
        status: {
            activeState: 'Idle',
            mpos: { x: '-137.500', y: '-95.750', z: '-3.000' },
            wpos: { x: '12.500', y: '4.250', z: '5.000' },
            ov: [110, 50, 90]
        },
        parserstate: {
            modal: { wcs: 'G54', units: 'G21' },
            tool: '1',
            feedrate: '600',
            spindle: '12000'
        }
    });
    assert.equal(state.type, 'Grbl');
    assert.equal(state.activeState, ACTIVE_STATE.IDLE);
    assert.deepEqual(state.mpos, { x: -137.5, y: -95.75, z: -3 });
    assert.deepEqual(state.wpos, { x: 12.5, y: 4.25, z: 5 });
    assert.deepEqual(state.modal, { wcs: 'G54', units: 'G21' });
    assert.equal(state.tool, '1');
    assert.equal(state.feedrate, 600);
    assert.equal(state.spindle, 12000);
    assert.deepEqual(state.overrides, { feed: 110, rapid: 50, spindle: 90 });
});

test('Grbl state without overrides defaults them to 100%', () => {
    const state = normalizeControllerState('Grbl', { status: { activeState: 'Run' } });
    assert.deepEqual(state.overrides, { feed: 100, rapid: 100, spindle: 100 });
});

test('Smoothie is handled like Grbl', () => {
    const state = normalizeControllerState('Smoothie', {
        status: { activeState: 'Hold', wpos: { x: '1.0000', y: '2.0000', z: '3.0000' } },
        parserstate: { modal: { wcs: 'G55' } }
    });
    assert.equal(state.activeState, ACTIVE_STATE.HOLD);
    assert.deepEqual(state.wpos, { x: 1, y: 2, z: 3 });
    assert.equal(state.modal.wcs, 'G55');
});

test('Marlin uses its single position for both and has no work position', () => {
    const state = normalizeControllerState('Marlin', {
        pos: { x: '10.000', y: '20.000', z: '1.500', e: '0.000' },
        modal: { units: 'G21' },
        ovF: 120,
        ovS: 80,
        feedrate: 1500
    });
    assert.equal(state.activeState, ACTIVE_STATE.UNKNOWN);
    assert.deepEqual(state.mpos, { x: 10, y: 20, z: 1.5 });
    assert.deepEqual(state.wpos, { x: 10, y: 20, z: 1.5 });
    assert.equal(state.hasWorkPosition, false);
    assert.deepEqual(state.overrides, { feed: 120, rapid: 100, spindle: 80 });
    assert.equal(state.feedrate, 1500);
});

test('TinyG machine state numbers map to the shared state names', () => {
    const cases = [[1, 'Idle'], [2, 'Alarm'], [5, 'Run'], [6, 'Hold'], [9, 'Home'], [10, 'Jog'], [11, 'Door'], [13, 'Alarm']];
    for (const [machineState, expected] of cases) {
        const state = normalizeControllerState('TinyG', { sr: { machineState } });
        assert.equal(state.activeState, expected, `machineState ${machineState}`);
    }
});

test('TinyG positions come from the status report', () => {
    const state = normalizeControllerState('TinyG', {
        sr: { machineState: 1, mpos: { x: '1', y: '2', z: '3', a: '90' }, wpos: { x: '0', y: '0', z: '0' }, tool: 2 }
    });
    assert.deepEqual(state.mpos, { x: 1, y: 2, z: 3, a: 90 });
    assert.equal(state.tool, 2);
});

test('An unknown controller type gives the empty state', () => {
    const state = normalizeControllerState('Foo', { anything: true });
    assert.equal(state.type, 'Foo');
    assert.equal(state.activeState, ACTIVE_STATE.UNKNOWN);
    assert.deepEqual(state.wpos, { x: 0, y: 0, z: 0 });
});

test('toPosition keeps extra axes and replaces invalid numbers with 0', () => {
    assert.deepEqual(toPosition({ x: '1', y: 'abc', z: '2', a: '45' }), { x: 1, y: 0, z: 2, a: 45 });
    assert.deepEqual(toPosition(undefined), { x: 0, y: 0, z: 0 });
});
