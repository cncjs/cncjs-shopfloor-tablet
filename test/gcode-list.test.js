import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createErrorTracker, followIndex, lineState, programLines, scrollFor, visibleRange } from '../src/js/gcode-list.js';

test('the listing has the lines cncjs streams, with file line numbers', () => {
    const lines = programLines('G21\r\n\n  \n; comment\nG0 X1\n');
    assert.deepEqual(lines, [
        { number: 1, text: 'G21' },
        { number: 4, text: '; comment' },
        { number: 5, text: 'G0 X1' },
    ]);
    assert.deepEqual(programLines(''), []);
    assert.deepEqual(programLines(undefined), []);
});

test('each line is done, running, sent or to come, from the sender counts', () => {
    const sender = { sent: 5, received: 2 };
    const states = [0, 1, 2, 3, 4, 5, 6].map((i) => lineState(i, sender, new Map()));
    assert.deepEqual(states, ['done', 'done', 'running', 'sent', 'sent', 'pending', 'pending']);
    assert.equal(lineState(0, { sent: 0, received: 0 }, new Map()), 'pending');
    // All answered: nothing is running.
    assert.deepEqual([0, 1].map((i) => lineState(i, { sent: 2, received: 2 }, new Map())), ['done', 'done']);
});

test('an error line stays red whatever the counts say', () => {
    const errors = new Map([[1, 'error:20']]);
    assert.equal(lineState(1, { sent: 5, received: 4 }, errors), 'error');
    assert.equal(lineState(1, { sent: 0, received: 0 }, errors), 'error');
});

test('following keeps the running line, else the last answered one, in view', () => {
    assert.equal(followIndex({ sent: 0, received: 0 }), -1);
    assert.equal(followIndex({ sent: 6, received: 3 }), 3);
    assert.equal(followIndex({ sent: 10, received: 10 }), 9);
});

test('only the rows in view (and a few more) are drawn', () => {
    assert.deepEqual(visibleRange(0, 240, 24, 100000, 5), { first: 0, last: 15 });
    assert.deepEqual(visibleRange(24000, 240, 24, 100000, 5), { first: 995, last: 1015 });
    assert.deepEqual(visibleRange(0, 240, 24, 3, 5), { first: 0, last: 3 });
    assert.deepEqual(visibleRange(0, 240, 24, 0, 5), { first: 0, last: 0 });
});

test('the followed row sits a third down the view, within the list', () => {
    assert.equal(scrollFor(0, 300, 24, 1000), 0);
    assert.equal(scrollFor(100, 300, 24, 1000), 2400 - 100);
    assert.equal(scrollFor(999, 300, 24, 1000), 24000 - 300);
    assert.equal(scrollFor(5, 300, 24, 3), 0);
});

test('an error is put on the line cncjs names before it', () => {
    const tracker = createErrorTracker();
    assert.equal(tracker.read('ok'), false);
    assert.equal(tracker.read('> G1 X10 F0 (ln=7)'), false);
    assert.equal(tracker.read('error:22 (Undefined feed rate)'), true);
    assert.deepEqual([...tracker.errors], [[6, 'error:22 (Undefined feed rate)']]);
    // An error without its (ln=N) line (e.g. outside a job) marks nothing.
    assert.equal(tracker.read('error:20 (Unsupported command)'), false);
    // Something else in between breaks the pair.
    tracker.read('> G1 X1 (ln=9)');
    tracker.read('[MSG:something]');
    assert.equal(tracker.read('error:9'), false);
    assert.equal(tracker.errors.size, 1);
    tracker.reset();
    assert.equal(tracker.errors.size, 0);
});
