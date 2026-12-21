import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    probeServer, watchServer, parseCncjsOfflineFallback, readCncjsOfflineFallback,
    resolveOfflineFallback, describeOfflineFallback, createOfflineFallback, RECOVERY_DELAY
} from '../src/js/server-watch.js';
import { createModel } from '../src/js/model.js';
import { createSettings } from '../src/js/settings.js';

test('a probe counts network errors and proxy errors as unreachable', async () => {
    assert.equal(await probeServer('/tablet/', async () => ({ status: 200 })), true);
    assert.equal(await probeServer('/tablet/', async () => ({ status: 401 })), true, 'any answer from cncjs means it is up');
    assert.equal(await probeServer('/tablet/', async () => ({ status: 502 })), false);
    assert.equal(await probeServer('/tablet/', async () => { throw new TypeError('Failed to fetch'); }), false);
});

/**
 * @brief Runs watchServer with a fake clock; each step settles one probe.
 */
function fakeWatch(results) {
    let clock = 0;
    let pending = null;
    let calls = 0;
    const stop = watchServer({
        probe: () => Promise.resolve(results[Math.min(calls++, results.length - 1)]),
        onUnreachable: () => { fired = clock; },
        now: () => clock,
        setTimer: (fn, ms) => { pending = { fn, at: clock + ms }; return 1; },
        clearTimer: () => { pending = null; }
    });
    let fired = null;
    return {
        async step() {
            if (!pending) return false;
            clock = pending.at;
            const { fn } = pending;
            pending = null;
            fn();
            await new Promise((r) => setImmediate(r));
            return true;
        },
        get fired() { return fired; },
        stop
    };
}

test('the watch fires once after 30 s of continuous failure', async () => {
    const watch = fakeWatch([false]);
    while (watch.fired === null && await watch.step());
    assert.ok(watch.fired >= RECOVERY_DELAY * 1000 && watch.fired < RECOVERY_DELAY * 1000 + 4000, `fired at ${watch.fired}`);
    assert.equal(await watch.step(), false, 'no more probes after firing');
});

test('a successful probe resets the clock', async () => {
    const results = [...Array(8).fill(false), true, ...Array(20).fill(false)];
    const watch = fakeWatch(results);
    while (watch.fired === null && await watch.step());
    assert.ok(watch.fired > 8 * 3000 + 30000, `fired at ${watch.fired}`);
});

test('cncjs puts offlineFallback into its start page', async () => {
    const page = (json) => `<html><head><script id="cncjs-config" type="application/json">${json}</script></head></html>`;
    assert.equal(parseCncjsOfflineFallback(page('{"connectionRecovery":{"offlineFallback":true}}')), true);
    assert.equal(parseCncjsOfflineFallback(page('{"connectionRecovery":{"offlineFallback":false}}')), false);
    assert.equal(parseCncjsOfflineFallback(page('not json')), null);
    assert.equal(parseCncjsOfflineFallback('<html>older cncjs</html>'), null);
    assert.equal(await readCncjsOfflineFallback('/', async () => ({ ok: true, text: async () => page('{"connectionRecovery":{"offlineFallback":true}}') })), true);
    assert.equal(await readCncjsOfflineFallback('/', async () => { throw new Error('down'); }), null);
});

test('the device setting overrides cncjs; unknown means off', () => {
    assert.equal(resolveOfflineFallback('cncjs', true), true);
    assert.equal(resolveOfflineFallback('cncjs', false), false);
    assert.equal(resolveOfflineFallback('cncjs', null), false);
    assert.equal(resolveOfflineFallback('on', false), true);
    assert.equal(resolveOfflineFallback('off', true), false);
    assert.match(describeOfflineFallback({ setting: 'cncjs', cncjsValue: null, controlled: true }), /Could not read/);
    assert.match(describeOfflineFallback({ setting: 'on', cncjsValue: null, controlled: false }), /service worker/);
});

test('the watch runs only while the server is gone after having been there', () => {
    const model = createModel();
    const settings = createSettings(null);
    let watching = 0;
    let stopped = 0;
    let reloads = 0;
    let trigger = null;
    createOfflineFallback({
        model, settings,
        getCncjsValue: () => true,
        isControlled: () => true,
        reload: () => { reloads += 1; },
        watch: ({ onUnreachable }) => { watching += 1; trigger = onUnreachable; return () => { stopped += 1; }; }
    });
    model.patch('server', { status: 'disconnected' });
    assert.equal(watching, 0, 'never connected yet: the page load itself handles that');
    model.patch('server', { status: 'connected' });
    model.patch('server', { status: 'disconnected' });
    assert.equal(watching, 1);
    model.patch('server', { status: 'connected' });
    assert.equal(stopped, 1, 'stops when the server is back');
    model.patch('server', { status: 'disconnected' });
    settings.update({ offlineFallback: 'off' });
    assert.equal(stopped, 2, 'stops when switched off');
    settings.update({ offlineFallback: 'on' });
    trigger();
    assert.equal(reloads, 1);
});
