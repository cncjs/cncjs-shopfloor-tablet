import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    describeLine, lastAlarmCode, describeAlarm, canSendCommands, pushHistory,
    insertKey, backspace, macroContext, previewMacro
} from '../src/js/mdi.js';

test('console lines are classified, and Grbl errors and alarms explained', () => {
    assert.deepEqual(describeLine({ dir: 'out', text: 'G0 X1' }), { kind: 'sent', text: '> G0 X1', note: '' });
    assert.equal(describeLine({ dir: 'in', text: 'ok' }).kind, 'ok');
    assert.deepEqual(describeLine({ dir: 'in', text: 'error:22' }), { kind: 'error', text: 'error:22', note: 'Feed rate is not set.' });
    assert.deepEqual(describeLine({ dir: 'in', text: 'ALARM:1' }), { kind: 'alarm', text: 'ALARM:1', note: 'Hard limit' });
    assert.equal(describeLine({ dir: 'in', text: 'error:99' }).note, '');
    assert.equal(describeLine({ dir: 'in', text: '[MSG:Reset to continue]' }).kind, 'info');
});

test('the alarm card uses the latest ALARM line', () => {
    const messages = [{ dir: 'in', text: 'ALARM:2' }, { dir: 'out', text: '$X' }, { dir: 'in', text: 'ALARM:9' }, { dir: 'in', text: 'ok' }];
    assert.equal(lastAlarmCode(messages), 9);
    assert.equal(lastAlarmCode([]), null);
    assert.equal(describeAlarm(9).title, 'ALARM:9 · Homing fail');
    assert.equal(describeAlarm(null).title, 'Alarm');
});

test('commands are refused during a job', () => {
    assert.equal(canSendCommands({ connected: true, workflow: 'idle' }), true);
    assert.equal(canSendCommands({ connected: true, workflow: 'paused' }), false);
    assert.equal(canSendCommands({ connected: false, workflow: 'idle' }), false);
});

test('history keeps the newest first without duplicates', () => {
    assert.deepEqual(pushHistory(['$G', 'G0 Z5'], ' G0 Z5 '), ['G0 Z5', '$G']);
    assert.deepEqual(pushHistory(['a', 'b', 'c'], 'd', 3), ['d', 'a', 'b']);
    assert.deepEqual(pushHistory(['a'], '  '), ['a']);
});

test('the keyboard inserts at the caret and spaces letters after values', () => {
    let state = { value: '', caret: 0 };
    for (const key of ['G', '0', 'X', '1', '.', '5', 'Y', '-', '2']) {
        state = insertKey(state.value, state.caret, key);
    }
    assert.deepEqual(state, { value: 'G0 X1.5 Y-2', caret: 11 });
    assert.deepEqual(insertKey('G0 Y2', 3, 'X'), { value: 'G0 XY2', caret: 4 });
    assert.deepEqual(insertKey('$', 1, 'H'), { value: '$H', caret: 2 });
    assert.deepEqual(backspace('G0 X1', 5), { value: 'G0 X', caret: 4 });
    assert.deepEqual(backspace('G0', 0), { value: 'G0', caret: 0 });
});

test('macros get the program bounds like in cncjs', () => {
    assert.deepEqual(macroContext(null), { xmin: 0, xmax: 0, ymin: 0, ymax: 0, zmin: 0, zmax: 0 });
    assert.deepEqual(macroContext({ min: { x: -1.23456, y: 0, z: -3 }, max: { x: 80, y: 40, z: 5 } }),
        { xmin: -1.235, xmax: 80, ymin: 0, ymax: 40, zmin: -3, zmax: 5 });
    assert.equal(previewMacro('G91\n\nG0 Z5\nG90\nG0 X0 Y0\nM5'), 'G91\nG0 Z5\nG90\nG0 X0 Y0\n…');
});

test('markers and the recent-commands count', async () => {
    const { parseRecentShown } = await import('../src/js/mdi.js');
    assert.deepEqual(describeLine({ dir: 'note', text: 'Macro: Probe Z' }), { kind: 'marker', text: '▸ Macro: Probe Z', note: '' });
    assert.equal(parseRecentShown(' 0 '), 0);
    assert.equal(parseRecentShown('12'), 12);
    assert.equal(parseRecentShown('21'), null);
    assert.equal(parseRecentShown('2.5'), null);
});
