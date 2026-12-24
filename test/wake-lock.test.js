import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createWakeLock, wantsScreenOn } from '../src/js/wake-lock.js';

test('the screen stays on during a job', () => {
    assert.equal(wantsScreenOn('running'), true);
    assert.equal(wantsScreenOn('paused'), true);
    assert.equal(wantsScreenOn('idle'), false);
});

/**
 * @brief A fake navigator.wakeLock and document for the tests.
 */
function fakes() {
    const listeners = {};
    const doc = { visibilityState: 'visible', addEventListener: (name, fn) => { listeners[name] = fn; } };
    const locks = [];
    const nav = {
        wakeLock: {
            request: async () => {
                const lock = {
                    released: false,
                    handlers: [],
                    addEventListener(name, fn) { this.handlers.push(fn); },
                    async release() { this.released = true; this.handlers.forEach((fn) => fn()); },
                };
                locks.push(lock);
                return lock;
            },
        },
    };
    return { doc, nav, locks, listeners };
}

test('the lock is taken during a job and given back after', async () => {
    const { doc, nav, locks } = fakes();
    const wake = createWakeLock({ nav, doc });
    assert.equal(wake.supported, true);
    await wake.set(true);
    assert.equal(wake.held(), true);
    await wake.set(true);
    assert.equal(locks.length, 1, 'asked once');
    await wake.set(false);
    assert.equal(wake.held(), false);
    assert.equal(locks[0].released, true);
});

test('the lock is taken again when the page comes back', async () => {
    const { doc, nav, locks, listeners } = fakes();
    const wake = createWakeLock({ nav, doc });
    await wake.set(true);
    // The browser releases it when the page is hidden.
    doc.visibilityState = 'hidden';
    await locks[0].release();
    assert.equal(wake.held(), false);
    doc.visibilityState = 'visible';
    await listeners.visibilitychange();
    assert.equal(wake.held(), true);
    assert.equal(locks.length, 2);
});

test('without the API nothing happens', async () => {
    const wake = createWakeLock({ nav: {}, doc: { addEventListener() {} } });
    assert.equal(wake.supported, false);
    await wake.set(true);
    assert.equal(wake.held(), false);
});
