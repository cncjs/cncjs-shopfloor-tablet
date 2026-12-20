import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFullscreen } from '../src/js/fullscreen.js';
import { createSettings } from '../src/js/settings.js';

/**
 * @brief Creates a stand-in document with the Fullscreen API.
 * @param enabled - value of fullscreenEnabled
 */
function fakeDocument(enabled = true) {
    const listeners = {};
    const doc = {
        fullscreenEnabled: enabled,
        fullscreenElement: null,
        requests: 0,
        exits: 0,
        documentElement: {
            requestFullscreen: async () => {
                doc.requests++;
                doc.fullscreenElement = doc.documentElement;
                doc.fire('fullscreenchange');
            }
        },
        exitFullscreen: async () => {
            doc.exits++;
            doc.fullscreenElement = null;
            doc.fire('fullscreenchange');
        },
        addEventListener: (name, fn, options) => {
            (listeners[name] ||= []).push({ fn, once: options?.once });
        },
        removeEventListener: (name, fn) => {
            listeners[name] = (listeners[name] || []).filter((l) => l.fn !== fn);
        },
        fire: (name, event = {}) => {
            const list = listeners[name] || [];
            listeners[name] = list.filter((l) => !l.once);
            for (const l of list) {
                l.fn(event);
            }
        },
        count: (name) => (listeners[name] || []).length
    };
    return doc;
}

/**
 * @brief Creates a settings store in memory.
 * @param fields - initial settings
 */
function memorySettings(fields = {}) {
    const data = { 'cncjs-shopfloor-tablet': JSON.stringify(fields) };
    return createSettings({ getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } });
}

test('with the setting on, the first tap after loading enters full screen', () => {
    const doc = fakeDocument();
    createFullscreen({ settings: memorySettings({ fullscreen: true }), doc });
    assert.equal(doc.requests, 0, 'not without a tap');
    doc.fire('pointerdown', { target: { closest: () => null } });
    assert.equal(doc.requests, 1);
});

test('with the setting off, taps do nothing', () => {
    const doc = fakeDocument();
    createFullscreen({ settings: memorySettings({ fullscreen: false }), doc });
    assert.equal(doc.count('pointerdown'), 0);
});

test('leaving full screen while the setting is on waits for the next tap', async () => {
    const doc = fakeDocument();
    const fs = createFullscreen({ settings: memorySettings({ fullscreen: false }), doc });
    fs.setEnabled(true);
    assert.equal(doc.requests, 1, 'the switch itself enters full screen');
    await Promise.resolve();
    doc.fullscreenElement = null;
    doc.fire('fullscreenchange'); // e.g. switching apps
    doc.fire('pointerdown', { target: { closest: () => null } });
    assert.equal(doc.requests, 2);
});

test('switching the setting off leaves full screen and stops re-entering', async () => {
    const doc = fakeDocument();
    const settings = memorySettings({ fullscreen: false });
    const fs = createFullscreen({ settings, doc });
    fs.setEnabled(true);
    await Promise.resolve();
    fs.setEnabled(false);
    assert.equal(doc.exits, 1);
    assert.equal(settings.get().fullscreen, false);
    doc.fire('pointerdown', { target: { closest: () => null } });
    assert.equal(doc.requests, 1, 'no new request');
});

test('a tap on the switch itself does not enter full screen first', () => {
    const doc = fakeDocument();
    createFullscreen({ settings: memorySettings({ fullscreen: true }), doc });
    doc.fire('pointerdown', { target: { closest: (sel) => (sel === '[data-fullscreen-switch]' ? {} : null) } });
    assert.equal(doc.requests, 0);
    assert.equal(doc.count('pointerdown'), 1, 'still waiting for another tap');
});

test('browsers without full screen support report it', () => {
    const fs = createFullscreen({ settings: memorySettings({ fullscreen: true }), doc: fakeDocument(false) });
    assert.equal(fs.supported, false);
});
