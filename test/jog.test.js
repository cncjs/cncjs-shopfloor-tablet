import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    displayUnits, unitsCommand, toDisplayUnits, formatPosition, gcodeNumber, jogAvailability, jogCommands,
    canCancelJog, setWorkPositionCommand, gotoCommands, parseSteps
} from '../src/js/jog.js';

test('display units follow the modal units', () => {
    assert.equal(displayUnits({ units: 'G20' }), 'in');
    assert.equal(displayUnits({ units: 'G21' }), 'mm');
    assert.equal(displayUnits({}), 'mm');
    assert.equal(toDisplayUnits(25.4, 'in'), 1);
    assert.equal(toDisplayUnits(25.4, 'mm'), 25.4);
});

test('positions are formatted with fixed decimals and a real minus sign', () => {
    assert.equal(formatPosition(12.5, 'mm'), '12.500');
    assert.equal(formatPosition(-137.5, 'mm'), '\u2212137.500');
    assert.equal(formatPosition(-0.0001, 'mm'), '0.000', 'no negative zero');
    assert.equal(formatPosition(1, 'in'), '1.0000');
    assert.equal(formatPosition(NaN, 'mm'), '0.000');
});

test('G-code numbers have no exponent or trailing zeros', () => {
    assert.equal(gcodeNumber(12.7), '12.7');
    assert.equal(gcodeNumber(0.001 * 25.4), '0.0254');
    assert.equal(gcodeNumber(-0), '0');
    assert.equal(gcodeNumber(1e-7), '0');
});

test('jogging is allowed only when idle or already jogging, and never during a job', () => {
    const idle = jogAvailability({ workflow: 'idle', activeState: 'Idle', connected: true });
    assert.deepEqual(idle, { canJog: true, canSet: true, canHome: true });

    const running = jogAvailability({ workflow: 'running', activeState: 'Run', connected: true });
    assert.equal(running.canJog, false);

    const paused = jogAvailability({ workflow: 'paused', activeState: 'Idle', connected: true });
    assert.equal(paused.canJog, false, 'paused jobs lock even when the machine is idle');
    assert.equal(paused.canSet, false);

    const alarm = jogAvailability({ workflow: 'idle', activeState: 'Alarm', connected: true });
    assert.deepEqual([alarm.canJog, alarm.canSet, alarm.canHome], [false, false, true]);

    const jogging = jogAvailability({ workflow: 'idle', activeState: 'Jog', connected: true });
    assert.deepEqual([jogging.canJog, jogging.canSet], [true, false]);

    const mdiMove = jogAvailability({ workflow: 'idle', activeState: 'Run', connected: true });
    assert.equal(mdiMove.canJog, false);

    const marlin = jogAvailability({ workflow: 'idle', activeState: '', connected: true });
    assert.equal(marlin.canJog, true, 'Marlin reports no state');

    assert.equal(jogAvailability({ workflow: 'idle', activeState: 'Idle', connected: false }).canJog, false);
});

test('Grbl jogs with $J= in millimeters', () => {
    assert.deepEqual(jogCommands('Grbl', { X: 1 }, { units: 'mm', feedMm: 1000 }), ['$J=G91 G21 X1 F1000']);
    assert.deepEqual(jogCommands('Grbl', { X: -0.1, Y: 0.1 }, { units: 'mm', feedMm: 1000 }), ['$J=G91 G21 X-0.1 Y0.1 F1000']);
    assert.deepEqual(jogCommands('Grbl', { Z: 0.01 }, { units: 'in', feedMm: 300 }), ['$J=G91 G21 Z0.254 F300'], 'inch steps are converted');
});

test('other controllers jog with a relative G1 in their own units', () => {
    assert.deepEqual(jogCommands('Marlin', { X: 10 }, { units: 'mm', feedMm: 1000 }), ['G91', 'G1 X10 F1000', 'G90']);
    assert.deepEqual(jogCommands('TinyG', { Y: 0.1 }, { units: 'in', feedMm: 254 }), ['G91', 'G1 Y0.1 F10', 'G90']);
    assert.deepEqual(jogCommands('Grbl', { X: 0 }, { units: 'mm', feedMm: 1000 }), [], 'nothing to move');
});

test('jog cancel exists for Grbl and TinyG only', () => {
    assert.equal(canCancelJog('Grbl'), true);
    assert.equal(canCancelJog('TinyG'), true);
    assert.equal(canCancelJog('Marlin'), false);
    assert.equal(canCancelJog('Smoothie'), false);
});

test('setting a work position uses G10 L20 for the active offset, G92 on Marlin', () => {
    assert.equal(setWorkPositionCommand('Grbl', 'G54', { X: 0 }), 'G10 L20 P1 X0');
    assert.equal(setWorkPositionCommand('Grbl', 'G56', { X: 0, Y: 0, Z: 0 }), 'G10 L20 P3 X0 Y0 Z0');
    assert.equal(setWorkPositionCommand('Smoothie', 'G59', { Z: 12.7 }), 'G10 L20 P6 Z12.7');
    assert.equal(setWorkPositionCommand('Grbl', undefined, { X: 1 }), 'G10 L20 P1 X1', 'defaults to G54');
    assert.equal(setWorkPositionCommand('Marlin', 'G54', { X: 0 }), 'G92 X0');
});

test('go to moves absolutely at rapid speed', () => {
    assert.deepEqual(gotoCommands({ X: 0, Y: 0 }), ['G90', 'G0 X0 Y0']);
    assert.deepEqual(gotoCommands({ Z: -1.5 }), ['G90', 'G0 Z-1.5']);
});

test('step lists are parsed, sorted and cleaned', () => {
    assert.deepEqual(parseSteps('10, 0.1 1 0.01'), [0.01, 0.1, 1, 10]);
    assert.deepEqual(parseSteps('1, 1, x, -2, 0'), [1]);
    assert.deepEqual(parseSteps(''), []);
});

test('jog buttons and axes are read from the panel', async () => {
    const { parseJog, machineAxes } = await import('../src/js/views/jog-panel.js');
    assert.deepEqual(parseJog('X-,Y+', 1), { X: -1, Y: 1 });
    assert.deepEqual(parseJog('Z+', 0.1), { Z: 0.1 });
    assert.deepEqual(machineAxes({ mpos: { x: 0, y: 0, z: 0 } }), ['X', 'Y', 'Z']);
    assert.deepEqual(machineAxes({ mpos: { x: 0, y: 0, z: 0, a: 90 } }), ['X', 'Y', 'Z', 'A']);
});

test('unitsCommand switches the controller with G20 or G21', () => {
    assert.equal(unitsCommand('in'), 'G20');
    assert.equal(unitsCommand('mm'), 'G21');
});

test('zero confirmations name the axes and the values being replaced', async () => {
    const { zeroConfirmation } = await import('../src/js/views/jog-panel.js');
    const positions = { X: 12.5, Y: -4.25, Z: 5 };
    const allAxes = ['X', 'Y', 'Z'];
    assert.deepEqual(zeroConfirmation({ axes: ['X', 'Y'], allAxes, positions, units: 'mm', offset: 'G54' }), {
        title: 'Zero X and Y?',
        message: 'Sets the work position of X and Y to 0 here (G54). Now: X 12.500, Y \u22124.250 mm.',
        confirmLabel: 'Zero X and Y'
    });
    const all = zeroConfirmation({ axes: allAxes, allAxes, positions, units: 'mm', offset: 'G55' });
    assert.equal(all.title, 'Zero all axes?');
    assert.equal(all.confirmLabel, 'Zero all');
    assert.match(all.message, /X 12\.500, Y −4\.250, Z 5\.000 mm/);
    assert.equal(zeroConfirmation({ axes: ['Z'], allAxes, positions, units: 'in', offset: 'G92' }).message,
        'Sets the work position of Z to 0 here (G92). Now: Z 5.0000 in.');
});

test('the X0 Y0 confirmation says where the move starts and at which Z', async () => {
    const { gotoConfirmation } = await import('../src/js/views/jog-panel.js');
    const question = gotoConfirmation({ positions: { X: 12.5, Y: 4.25, Z: 5 }, units: 'mm', offset: 'G54' });
    assert.equal(question.title, 'Move to X0 Y0?');
    assert.equal(question.message, 'Moves at rapid speed to X0 Y0 in G54, at the current Z height (Z 5.000 mm). Now at X 12.500, Y 4.250 mm.');
});

test('rotary axes are degrees: never converted, own feed for rotary-only jogs', async () => {
    const { isRotary, axisUnits, unitLabel, jogCommands, toDisplayUnits, formatPosition } = await import('../src/js/jog.js');
    assert.equal(isRotary('A'), true);
    assert.equal(isRotary('z'), false);
    assert.equal(axisUnits('A', 'in'), 'deg');
    assert.equal(axisUnits('X', 'in'), 'in');
    assert.equal(unitLabel('deg'), '°');
    assert.equal(toDisplayUnits(90, 'deg'), 90);
    assert.equal(formatPosition(90, 'deg'), '90.000');
    assert.deepEqual(jogCommands('Grbl', { A: 15 }, { units: 'in', feedMm: 300, feedDeg: 1800 }), ['$J=G91 G21 A15 F1800']);
    assert.deepEqual(jogCommands('Grbl', { Z: 0.1 }, { units: 'in', feedMm: 300, feedDeg: 1800 }), ['$J=G91 G21 Z2.54 F300']);
    assert.deepEqual(jogCommands('Marlin', { A: -5 }, { units: 'in', feedMm: 300, feedDeg: 1800 }), ['G91', 'G1 A-5 F1800', 'G90']);
});

test('shown axes: X, Y, Z always, reported extra axes unless hidden; the jog column falls back to Z', async () => {
    const { machineAxes, reportedExtraAxes, columnAxis } = await import('../src/js/views/jog-panel.js');
    const machine = { mpos: { x: 0, y: 0, z: 0, a: 0, c: 0 } };
    assert.deepEqual(reportedExtraAxes(machine), ['A', 'C']);
    assert.deepEqual(machineAxes(machine), ['X', 'Y', 'Z', 'A', 'C']);
    assert.deepEqual(machineAxes(machine, ['C']), ['X', 'Y', 'Z', 'A']);
    assert.deepEqual(machineAxes({ mpos: { x: 0, y: 0, z: 0 } }), ['X', 'Y', 'Z']);
    assert.equal(columnAxis('A', ['X', 'Y', 'Z', 'A']), 'A');
    assert.equal(columnAxis('B', ['X', 'Y', 'Z', 'A']), 'Z', 'B is not shown');
    assert.equal(columnAxis('X', ['X', 'Y', 'Z']), 'Z');
});

test('confirmations give rotary axes in degrees', async () => {
    const { zeroConfirmation } = await import('../src/js/views/jog-panel.js');
    const question = zeroConfirmation({ axes: ['X', 'Y', 'Z', 'A'], allAxes: ['X', 'Y', 'Z', 'A'], positions: { X: 1, Y: 2, Z: 3, A: 90 }, units: 'mm', offset: 'G54' });
    assert.match(question.message, /Now: X 1\.000, Y 2\.000, Z 3\.000 mm, A 90\.000°\./);
});
