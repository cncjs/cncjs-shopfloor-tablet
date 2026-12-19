import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModel, MAX_MESSAGES } from '../src/js/model.js';

test('patch merges fields and notifies listeners of that slice only', () => {
    const model = createModel();
    const seen = [];
    model.subscribe(['connection'], (value, slice) => seen.push([slice, value.status]));
    model.subscribe(['machine'], () => seen.push(['machine']));

    model.patch('connection', { status: 'open', port: '/dev/ttyUSB0' });

    assert.deepEqual(seen, [['connection', 'open']]);
    assert.equal(model.get().connection.port, '/dev/ttyUSB0');
    assert.equal(model.get().connection.lost, false, 'other fields are kept');
});

test('a listener without slices hears every change', () => {
    const model = createModel();
    const slices = [];
    model.subscribe(null, (value, slice) => slices.push(slice));
    model.set('ports', []);
    model.patch('workflow', { state: 'running' });
    assert.deepEqual(slices, ['ports', 'workflow']);
});

test('unsubscribe stops notifications', () => {
    const model = createModel();
    let calls = 0;
    const unsubscribe = model.subscribe(['ports'], () => calls++);
    model.set('ports', []);
    unsubscribe();
    model.set('ports', []);
    assert.equal(calls, 1);
});

test('unknown slices are rejected', () => {
    const model = createModel();
    assert.throws(() => model.patch('nope', {}), /Unknown model slice/);
    assert.throws(() => model.set('nope', 1), /Unknown model slice/);
});

test('messages are capped at MAX_MESSAGES and keep increasing ids', () => {
    const model = createModel();
    for (let i = 0; i < MAX_MESSAGES + 10; i++) {
        model.addMessage('in', `line ${i}`);
    }
    const { messages } = model.get();
    assert.equal(messages.length, MAX_MESSAGES);
    assert.equal(messages[0].text, 'line 10');
    assert.equal(messages.at(-1).id, MAX_MESSAGES + 10);
});

test('resetMachine clears machine-related slices but keeps server and ports', () => {
    const model = createModel();
    model.patch('server', { status: 'connected' });
    model.set('ports', [{ port: '/dev/ttyUSB0' }]);
    model.patch('workflow', { state: 'running' });
    model.patch('gcode', { loaded: true, name: 'a.nc' });

    model.resetMachine();

    const state = model.get();
    assert.equal(state.workflow.state, 'idle');
    assert.equal(state.gcode.loaded, false);
    assert.equal(state.server.status, 'connected');
    assert.equal(state.ports.length, 1);
});
