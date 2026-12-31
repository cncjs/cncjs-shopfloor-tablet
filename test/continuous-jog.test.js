import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createContinuousJog, MAX_AHEAD_SECONDS, PIECE_SECONDS, pieceCommand, TICK_MS } from '../src/js/continuous-jog.js';

test('a piece is a quarter second of travel at the jog feed', () => {
    assert.equal(pieceCommand({ X: 1 }, { feedMm: 1200 }), '$J=G91 G21 X5 F1200');
    assert.equal(pieceCommand({ Z: -1 }, { feedMm: 300 }), '$J=G91 G21 Z-1.25 F300');
    // A diagonal covers the same path length.
    const diagonal = pieceCommand({ X: 1, Y: -1 }, { feedMm: 1200 });
    const [, x, y] = /X([\d.]+) Y(-[\d.]+)/.exec(diagonal);
    assert.ok(Math.abs(Math.hypot(Number(x), Number(y)) - 5) < 0.001);
    // Rotary axes use their own feed, in degrees.
    assert.equal(pieceCommand({ A: 1 }, { feedMm: 1000, feedDeg: 1800, rotaryOnly: true }), '$J=G91 G21 A7.5 F1800');
});

/**
 * @brief A jog controller with a fake clock and timer.
 */
function harness() {
    const sent = [];
    let cancels = 0;
    let clock = 0;
    let tick = null;
    const jog = createContinuousJog({
        write: (line) => sent.push(line),
        cancel: () => { cancels += 1; },
        now: () => clock,
        setInterval: (fn) => { tick = fn; return 1; },
        clearInterval: () => { tick = null; },
    });
    const advance = (ms) => {
        for (let t = 0; t < ms; t += TICK_MS) {
            clock += TICK_MS;
            tick?.();
        }
    };
    return { jog, sent, advance, cancels: () => cancels, ticking: () => tick !== null };
}

test('[JOG-11] holding keeps at most half a second of travel queued', () => {
    const { jog, sent, advance } = harness();
    jog.start({ X: 1 }, { feedMm: 1200 });
    assert.equal(sent.length, MAX_AHEAD_SECONDS / PIECE_SECONDS, 'two pieces to start smoothly');
    advance(2000);
    // Two seconds of holding: the pieces for two seconds plus what is queued, never more.
    assert.equal(sent.length, Math.round((2 + MAX_AHEAD_SECONDS) / PIECE_SECONDS));
    assert.ok(sent.every((line) => line === '$J=G91 G21 X5 F1200'));
});

test('[JOG-11] letting go cancels once and stops sending', () => {
    const { jog, sent, advance, cancels, ticking } = harness();
    jog.start({ Y: -1 }, { feedMm: 600 });
    advance(500);
    jog.stop();
    const count = sent.length;
    assert.equal(cancels(), 1);
    assert.equal(ticking(), false);
    assert.equal(jog.active(), false);
    advance(1000);
    assert.equal(sent.length, count);
    jog.stop();
    assert.equal(cancels(), 1, 'a second stop sends nothing');
});

test('a second start while held is ignored', () => {
    const { jog, sent } = harness();
    jog.start({ X: 1 }, { feedMm: 1200 });
    jog.start({ Y: 1 }, { feedMm: 1200 });
    assert.ok(sent.every((line) => line.includes('X5')));
});

test('[JOG-12] after a stall (page frozen), the queue restarts from now, not with a backlog', () => {
    const sent = [];
    let clock = 0;
    let tick = null;
    const jog = createContinuousJog({
        write: (line) => sent.push(line), cancel() {}, now: () => clock,
        setInterval: (fn) => { tick = fn; return 1; }, clearInterval() {},
    });
    jog.start({ X: 1 }, { feedMm: 1200 });
    assert.equal(sent.length, 2);
    clock += 3000;
    tick();
    assert.equal(sent.length, 4, 'only half a second queued again, not three seconds of pieces');
});
