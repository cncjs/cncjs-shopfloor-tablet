import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveTab, panelsForTab, tabFromHash } from '../src/js/router.js';
import { resolveColorMode } from '../src/js/color-mode.js';
import { loadSettings, createSettings, DEFAULT_SETTINGS, STORAGE_KEY } from '../src/js/settings.js';
import { baudrateOptions, controllerOptions, autoConnectPort } from '../src/js/views/connect.js';
import { describeStatus, describePort, describeNotice } from '../src/js/views/header.js';
import { configuredPortName, describePortEntry, shortPortLabel } from '../src/js/ports.js';
import { describeInstall } from '../src/js/pwa.js';

/**
 * @brief Creates an in-memory Storage stand-in.
 * @param initial - initial key/value pairs
 */
function memoryStorage(initial = {}) {
    const data = { ...initial };
    return {
        data,
        getItem: (key) => (key in data ? data[key] : null),
        setItem: (key, value) => { data[key] = String(value); }
    };
}

test('tabs are mapped between the phone and tablet layouts', () => {
    assert.equal(resolveTab('jog', 'tablet'), 'machine');
    assert.equal(resolveTab('run', 'tablet'), 'machine');
    assert.equal(resolveTab('machine', 'phone'), 'jog');
    assert.equal(resolveTab('mdi', 'phone'), 'mdi');
    assert.equal(resolveTab('', 'phone'), 'jog');
    assert.equal(resolveTab('nonsense', 'tablet'), 'machine');
});

test('the machine tab shows jog and run on a tablet, and offline shows connect', () => {
    assert.deepEqual(panelsForTab('machine', 'tablet', true), ['jog', 'run']);
    assert.deepEqual(panelsForTab('jog', 'phone', true), ['jog']);
    assert.deepEqual(panelsForTab('files', 'phone', false), ['connect']);
    assert.deepEqual(panelsForTab('settings', 'tablet', false), ['settings']);
});

test('#/connect shows the connection page offline and the first tab once connected', () => {
    assert.equal(resolveTab('connect', 'phone'), 'connect');
    assert.equal(resolveTab('connect', 'tablet'), 'connect');
    assert.deepEqual(panelsForTab('connect', 'phone', false), ['connect']);
    assert.deepEqual(panelsForTab('connect', 'phone', true), ['jog']);
    assert.deepEqual(panelsForTab('connect', 'tablet', true), ['jog', 'run']);
});

test('the probe tab is offered on both layouts, and an unknown tab falls back to the first', () => {
    assert.equal(resolveTab('probe', 'phone'), 'probe');
    assert.equal(resolveTab('probe', 'tablet'), 'probe');
    assert.equal(resolveTab('nonsense', 'tablet'), 'machine');
});

test('the tab is read from the hash', () => {
    assert.equal(tabFromHash('#/files'), 'files');
    assert.equal(tabFromHash('#run'), 'run');
    assert.equal(tabFromHash('#/probe/corner'), 'probe');
    assert.equal(tabFromHash(''), '');
});

test('color mode follows cncjs unless overridden', () => {
    assert.equal(resolveColorMode('cncjs', 'dark', false), 'dark');
    assert.equal(resolveColorMode('cncjs', 'system', true), 'dark');
    assert.equal(resolveColorMode('cncjs', 'system', false), 'light');
    assert.equal(resolveColorMode('light', 'dark', true), 'light');
    assert.equal(resolveColorMode('system', 'light', true), 'dark');
});

test('settings fall back to defaults and are saved on update', () => {
    assert.deepEqual(loadSettings(memoryStorage()), { ...DEFAULT_SETTINGS });
    assert.deepEqual(loadSettings(memoryStorage({ [STORAGE_KEY]: '{broken' })), { ...DEFAULT_SETTINGS });

    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ port: '/dev/ttyUSB0' }) });
    const settings = createSettings(storage);
    assert.equal(settings.get().port, '/dev/ttyUSB0');
    assert.equal(settings.get().autoConnect, true);

    let heard = null;
    settings.subscribe((s) => { heard = s.colorMode; });
    settings.update({ colorMode: 'dark' });
    assert.equal(heard, 'dark');
    assert.equal(JSON.parse(storage.data[STORAGE_KEY]).colorMode, 'dark');
});

test('baud rates combine server and defaults without duplicates, highest first', () => {
    assert.deepEqual(baudrateOptions([115200, 1000000]), [1000000, 250000, 115200, 57600, 38400, 19200, 9600]);
});

test('controllers keep the cncjs order and fall back to all when unknown', () => {
    assert.deepEqual(controllerOptions(['TinyG', 'Grbl', 'Marlin']), ['Grbl', 'Marlin', 'TinyG']);
    assert.deepEqual(controllerOptions([]), ['Grbl', 'Marlin', 'Smoothie', 'TinyG']);
});

test('auto-connect only opens the saved port when it is listed and allowed', () => {
    const ports = [{ port: '/dev/ttyUSB0' }, { port: '/dev/ttyAMA0' }];
    assert.equal(autoConnectPort(ports, { autoConnect: true, port: '/dev/ttyUSB0' }), '/dev/ttyUSB0');
    assert.equal(autoConnectPort(ports, { autoConnect: false, port: '/dev/ttyUSB0' }), '');
    assert.equal(autoConnectPort(ports, { autoConnect: true, port: '/dev/ttyUSB1' }), '');
    assert.equal(autoConnectPort(ports, { autoConnect: true, port: '' }), '');
});

test('the status pill reflects server, connection and machine state', () => {
    const server = { status: 'connected' };
    const open = { status: 'open' };
    assert.deepEqual(describeStatus({ status: 'connecting' }, { status: 'closed' }, {}), { text: 'Connecting', tone: 'muted' });
    assert.deepEqual(describeStatus({ status: 'disconnected' }, { status: 'closed' }, {}), { text: 'No server', tone: 'danger' });
    assert.deepEqual(describeStatus({ status: 'disconnected' }, { status: 'restoring' }, {}), { text: 'Reconnecting', tone: 'warn' });
    assert.deepEqual(describeStatus(server, { status: 'closed', lost: true }, {}), { text: 'Connection lost', tone: 'danger' });
    assert.deepEqual(describeStatus(server, { status: 'closed', lost: false }, {}), { text: 'Offline', tone: 'muted' });
    assert.deepEqual(describeStatus(server, open, { activeState: 'Idle' }), { text: 'Idle', tone: 'ok' });
    assert.deepEqual(describeStatus(server, open, { activeState: 'Hold' }), { text: 'Hold', tone: 'warn' });
    assert.deepEqual(describeStatus(server, open, { activeState: 'Alarm' }), { text: 'Alarm', tone: 'danger' });
    assert.deepEqual(describeStatus(server, open, { activeState: '' }), { text: 'Connected', tone: 'ok' });
});

test('the port label shortens the device path or uses the configured name', () => {
    assert.equal(describePort({ status: 'open', port: '/dev/ttyUSB0', controllerType: 'Grbl' }), 'Grbl · ttyUSB0');
    assert.equal(describePort({ status: 'closed', port: '/dev/ttyUSB0', controllerType: 'Grbl' }), '');
    const configured = [{ path: '/dev/ttyUSB0', manufacturer: 'AnoleX 3030 Pro' }];
    assert.equal(describePort({ status: 'open', port: '/dev/ttyUSB0', controllerType: 'Grbl' }, configured), 'Grbl · AnoleX 3030 Pro');
});

test('configured port names come first, the path second', () => {
    const configured = [{ path: '/dev/ttyUSB0', manufacturer: 'AnoleX 3030 Pro' }, { comName: '/dev/ttyS1', name: 'Laser' }];
    assert.equal(configuredPortName('/dev/ttyUSB0', configured), 'AnoleX 3030 Pro');
    assert.equal(configuredPortName('/dev/ttyS1', configured), 'Laser');
    assert.equal(configuredPortName('/dev/ttyAMA0', configured), '');
    assert.deepEqual(
        describePortEntry({ port: '/dev/ttyUSB0', manufacturer: 'AnoleX 3030 Pro' }, configured),
        { primary: 'AnoleX 3030 Pro', secondary: '/dev/ttyUSB0', named: true }
    );
    assert.deepEqual(
        describePortEntry({ port: '/dev/ttyACM0', manufacturer: 'Arduino (www.arduino.cc)' }, configured),
        { primary: '/dev/ttyACM0', secondary: 'Arduino (www.arduino.cc)', named: false }
    );
    assert.equal(shortPortLabel('/dev/ttyACM0', configured), 'ttyACM0');
});

test('Settings explains how the app can be installed', () => {
    assert.equal(describeInstall({ installed: true, available: false, secure: true }).canPrompt, false);
    assert.match(describeInstall({ installed: true, available: false, secure: true }).text, /Installed/);
    assert.match(describeInstall({ installed: false, available: false, secure: false }).text, /HTTPS/);
    assert.deepEqual(describeInstall({ installed: false, available: true, secure: true }).canPrompt, true);
    assert.match(describeInstall({ installed: false, available: false, secure: true }).text, /browser menu/);
});

test('edited step lists keep the closest selected step, and feeds must be positive', async () => {
    const { closestStep, parseFeed } = await import('../src/js/views/settings-panel.js');
    assert.equal(closestStep([0.05, 0.5, 5], 1), 0.5);
    assert.equal(closestStep([0.01, 0.1, 1, 10], 1), 1);
    assert.equal(parseFeed('1500'), 1500);
    assert.equal(parseFeed('0'), null);
    assert.equal(parseFeed('abc'), null);
});

test('the header notice explains locks and states that need action, and nothing else', () => {
    const open = { status: 'open' };
    const idle = { state: 'idle' };
    assert.equal(describeNotice({ status: 'closed' }, { activeState: 'Alarm' }, idle), null);
    assert.equal(describeNotice(open, { activeState: 'Idle' }, idle), null);
    assert.equal(describeNotice(open, { activeState: 'Run' }, idle), null, 'a Go to move needs no notice');
    assert.equal(describeNotice(open, { activeState: 'Home' }, idle), null);
    assert.equal(describeNotice(open, { activeState: 'Jog' }, idle), null);
    assert.equal(describeNotice(open, { activeState: 'Run' }, { state: 'running' }).text, 'Job running, controls locked');
    assert.equal(describeNotice(open, { activeState: 'Hold' }, { state: 'paused' }).text, 'Job paused, controls locked',
        'a paused job wins over the hold it causes');
    assert.equal(describeNotice(open, { activeState: 'Alarm' }, idle).tone, 'danger');
    assert.equal(describeNotice(open, { activeState: 'Hold' }, idle).text, 'Resume or reset');
    assert.match(describeNotice(open, { activeState: 'Door' }, idle).detail, /door is open/);
});
