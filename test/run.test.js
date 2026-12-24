import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobControls, formatDuration, jobProgress, describeHold, modalLine } from '../src/js/run.js';

test('job buttons follow the workflow and the machine state', () => {
    const base = { connected: true, loaded: true, workflow: 'idle', activeState: 'Idle' };
    assert.deepEqual(jobControls(base), { canStart: true, canPause: false, canResume: false, canStop: false, canUnload: true });
    assert.equal(jobControls({ ...base, activeState: 'Alarm' }).canStart, false);
    assert.equal(jobControls({ ...base, activeState: '' }).canStart, true, 'Marlin reports no state');
    assert.equal(jobControls({ ...base, loaded: false }).canStart, false);
    assert.deepEqual(jobControls({ ...base, workflow: 'running', activeState: 'Run' }),
        { canStart: false, canPause: true, canResume: false, canStop: true, canUnload: false });
    assert.deepEqual(jobControls({ ...base, workflow: 'paused', activeState: 'Hold' }),
        { canStart: false, canPause: false, canResume: true, canStop: true, canUnload: false });
    assert.equal(Object.values(jobControls({ ...base, connected: false })).some(Boolean), false);
});

test('durations read like a clock', () => {
    assert.equal(formatDuration(42_000), '0:42');
    assert.equal(formatDuration(724_000), '12:04');
    assert.equal(formatDuration(3_729_000), '1:02:09');
    assert.equal(formatDuration(0), '');
});

test('progress counts acknowledged lines', () => {
    assert.deepEqual(jobProgress({ total: 4812, sent: 1800, received: 1734 }), { line: 1734, total: 4812, percent: 36 });
    assert.deepEqual(jobProgress({ total: 0, received: 0 }), { line: 0, total: 0, percent: 0 });
    assert.deepEqual(jobProgress({ total: 10, received: 12 }), { line: 10, total: 10, percent: 100 });
});

test('hold reasons explain the pause; tool changes and errors ask before resuming', () => {
    assert.deepEqual(describeHold({ data: 'M6', msg: 'T2 M6' }), { title: 'Tool change (M6)', message: 'T2 M6', needsConfirm: true, toolChange: true });
    assert.equal(describeHold({ data: 'M0', msg: 'Check clamps' }).title, 'Program pause (M0)');
    assert.equal(describeHold({ err: true, msg: 'error:22' }).needsConfirm, true);
    assert.equal(describeHold(null).title, 'Paused');
});

test('the modal line follows $G: motion, groups, spindle and coolant, T, F, S', () => {
    assert.equal(modalLine({
        modal: { motion: 'G1', wcs: 'G54', plane: 'G17', units: 'G21', distance: 'G90', feedrate: 'G94', spindle: 'M3', coolant: 'M9' },
        tool: 1, spindle: 12000, feedrate: 600
    }), 'G1 G54 G17 G21 G90 G94 · M3 M9 · T1 F600 S12000');
    assert.equal(modalLine({ modal: { motion: 'G0', wcs: 'G55', spindle: 'M5', coolant: ['M7', 'M8'] }, tool: '', spindle: 0, feedrate: 0 }),
        'G0 G55 · M5 M7 M8 · F0 S0');
    assert.equal(modalLine({}), '');
});

test('the actual feed and speed show only while the machine moves', async () => {
    const { actualLine } = await import('../src/js/run.js');
    assert.equal(actualLine({ activeState: 'Run', actualFeedrate: 540, actualSpindle: 12000 }), 'F540 S12000');
    assert.equal(actualLine({ activeState: 'Idle', actualFeedrate: 0, actualSpindle: 0 }), '');
    assert.equal(actualLine({ activeState: 'Run', actualFeedrate: null }), '');
});

test('the progress line reads ready, running and finished', async () => {
    const { progressText } = await import('../src/js/views/run-panel.js');
    assert.equal(progressText({ total: 4812, received: 0 }, 'idle'), '4,812 lines · ready');
    assert.equal(progressText({ total: 4812, received: 1734, elapsedTime: 724_000, remainingTime: 1_290_000 }, 'running'),
        'Line 1,734 of 4,812 · 12:04 · ≈ 21:30 left');
    assert.equal(progressText({ total: 10, received: 10, startTime: 1000, finishTime: 61_000 }, 'idle'), 'Finished in 1:00');
});

test('override targets become a reset followed by steps', async () => {
    const { overrideSteps } = await import('../src/js/run.js');
    assert.deepEqual(overrideSteps(100), [0]);
    assert.deepEqual(overrideSteps(135), [0, 10, 10, 10, 1, 1, 1, 1, 1]);
    assert.deepEqual(overrideSteps(75), [0, -10, -10, -1, -1, -1, -1, -1]);
    assert.deepEqual(overrideSteps(500), [0, ...Array(10).fill(10)], 'clamped to 200');
    assert.deepEqual(overrideSteps(1), [0, ...Array(9).fill(-10)], 'clamped to 10');
});

test('the elapsed time counts on between cncjs reports, from this device\'s clock', async () => {
    const { createElapsedClock, progressText } = await import('../src/js/views/run-panel.js');
    const clock = createElapsedClock();
    // The server's start time is far from this device's clock: it doesn't matter.
    const sender = { total: 20, received: 19, startTime: 5_000_000, elapsedTime: 1_000 };
    assert.equal(clock.elapsed(sender, 100_000), 1_000);
    assert.equal(clock.elapsed(sender, 141_000), 42_000, 'no new report: counts on');
    assert.equal(clock.elapsed({ ...sender, elapsedTime: 30_000 }, 141_500), 30_000, 'a new report resets the count');
    assert.equal(clock.elapsed({ ...sender, elapsedTime: 30_000 }, 143_500), 32_000);
    assert.equal(clock.elapsed({ total: 20, startTime: 0, elapsedTime: 0 }, 200_000), 0, 'no job: no count');
    assert.equal(progressText(sender, 'running', 42_000), 'Line 19 of 20 · 0:42');
});
