import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CncConnection, describeOpenError } from '../src/js/connection.js';
import { createModel } from '../src/js/model.js';

/**
 * @brief A stand-in for a Socket.IO 2.x client socket.
 */
class FakeSocket {
    constructor(url, options) {
        this.url = url;
        this.options = options;
        this.handlers = {};
        this.emitted = [];
        this.disconnected = false;
    }

    on(eventName, handler) {
        (this.handlers[eventName] ||= []).push(handler);
    }

    emit(eventName, ...args) {
        this.emitted.push([eventName, ...args]);
    }

    removeAllListeners() {
        this.handlers = {};
    }

    disconnect() {
        this.disconnected = true;
    }

    // Simulates an event arriving from the server.
    receive(eventName, ...args) {
        for (const handler of this.handlers[eventName] || []) {
            handler(...args);
        }
    }

    // Returns the arguments of the last emit with this event name.
    lastEmit(eventName) {
        return this.emitted.filter(([name]) => name === eventName).at(-1);
    }
}

/**
 * @brief Creates a connection wired to a fake Socket.IO client.
 * @return { connection, model, sockets }
 */
function setup() {
    const sockets = [];
    const io = { connect: (url, options) => { const s = new FakeSocket(url, options); sockets.push(s); return s; } };
    const model = createModel();
    const connection = new CncConnection({ io, model });
    return { connection, model, sockets };
}

/**
 * @brief Connects and opens a Grbl port.
 * @return the setup with the port open
 */
function setupOpen() {
    const ctx = setup();
    ctx.connection.connect('tok');
    const socket = ctx.sockets[0];
    socket.receive('connect');
    socket.receive('serialport:open', { port: '/dev/ttyUSB0', baudrate: 115200, controllerType: 'Grbl', inuse: true });
    return { ...ctx, socket };
}

test('connect passes the token and lists ports after startup', () => {
    const { connection, model, sockets } = setup();
    connection.connect('abc');
    const socket = sockets[0];
    assert.equal(socket.options.query, 'token=abc');
    assert.equal(model.get().server.status, 'connecting');

    socket.receive('connect');
    socket.receive('startup', { loadedControllers: ['Grbl', 'Marlin'], baudrates: [250000], ports: [] });

    assert.equal(model.get().server.status, 'connected');
    assert.deepEqual(model.get().server.controllers, ['Grbl', 'Marlin']);
    assert.deepEqual(socket.lastEmit('list'), ['list']);

    socket.receive('serialport:list', [{ port: '/dev/ttyUSB0', manufacturer: 'wch.cn', inuse: false }]);
    assert.equal(model.get().ports[0].port, '/dev/ttyUSB0');
});

test('serialport:change asks for a fresh port list', () => {
    const { connection, sockets } = setup();
    connection.connect('t');
    sockets[0].emitted = [];
    sockets[0].receive('serialport:change', { port: '/dev/ttyUSB0', inuse: true });
    assert.deepEqual(sockets[0].lastEmit('list'), ['list']);
});

test('open sends the options and serialport:open marks the port open', () => {
    const { connection, model, sockets } = setup();
    connection.connect('t');
    const socket = sockets[0];
    socket.receive('connect');

    connection.open('/dev/ttyUSB0', { controllerType: 'Grbl', baudrate: '115200' });
    const [, port, options] = socket.lastEmit('open');
    assert.equal(port, '/dev/ttyUSB0');
    assert.deepEqual(options, { controllerType: 'Grbl', baudrate: 115200, rtscts: false });
    assert.equal(model.get().connection.status, 'opening');

    socket.receive('serialport:open', { port: '/dev/ttyUSB0', baudrate: 115200, controllerType: 'Grbl' });
    assert.equal(model.get().connection.status, 'open');
    assert.equal(connection.isOpen(), true);
});

test('an open error is shown and the port stays closed', () => {
    const { connection, model, sockets } = setup();
    connection.connect('t');
    sockets[0].receive('connect');
    connection.open('/dev/ttyUSB9', { controllerType: 'Grbl', baudrate: 115200 });
    const callback = sockets[0].lastEmit('open')[3];
    callback(new Error('Port not found'));
    assert.equal(model.get().connection.status, 'closed');
    assert.equal(model.get().connection.error, 'Port not found');
});

test('an open error that arrives as an empty object still gives a readable message', () => {
    const { connection, model, sockets } = setup();
    connection.connect('t');
    sockets[0].receive('connect');
    connection.open('/dev/ttyUSB0', { controllerType: 'Grbl', baudrate: 115200 });
    // Socket.IO 2 sends an Error as {}: the message is lost on the way.
    sockets[0].lastEmit('open')[3]({});
    assert.match(model.get().connection.error, /^Could not open \/dev\/ttyUSB0\./);
    assert.doesNotMatch(model.get().connection.error, /object Object/);

    sockets[0].receive('serialport:error', { err: {}, port: '/dev/ttyUSB0' });
    assert.match(model.get().connection.error, /^Could not open \/dev\/ttyUSB0\./);
});

test('describeOpenError keeps real messages', () => {
    assert.equal(describeOpenError('Port busy', '/dev/x'), 'Port busy');
    assert.equal(describeOpenError({ message: 'Access denied' }, '/dev/x'), 'Access denied');
    assert.equal(describeOpenError({ msg: 'Nope' }, '/dev/x'), 'Nope');
    assert.match(describeOpenError(undefined, ''), /^Could not open the serial port\./);
});

test('commands go to the open port and are refused otherwise', () => {
    const { connection, socket } = setupOpen();
    assert.equal(connection.command('homing'), true);
    assert.deepEqual(socket.lastEmit('command'), ['command', '/dev/ttyUSB0', 'homing']);
    assert.equal(connection.gcode(['G0 X0']), true);
    assert.deepEqual(socket.lastEmit('command'), ['command', '/dev/ttyUSB0', 'gcode', ['G0 X0']]);

    const closed = setup();
    closed.connection.connect('t');
    assert.equal(closed.connection.command('homing'), false);
});

test('controller state, workflow and sender updates reach the model', () => {
    const { model, socket } = setupOpen();
    socket.receive('controller:state', 'Grbl', { status: { activeState: 'Run', wpos: { x: '1', y: '2', z: '3' } } });
    socket.receive('workflow:state', 'running');
    socket.receive('sender:status', { total: 100, sent: 10, received: 9 });
    const state = model.get();
    assert.equal(state.machine.activeState, 'Run');
    assert.deepEqual(state.machine.wpos, { x: 1, y: 2, z: 3 });
    assert.equal(state.workflow.state, 'running');
    assert.equal(state.sender.received, 9);
});

test('gcode load and unload update the loaded program', () => {
    const { model, socket } = setupOpen();
    socket.receive('gcode:load', 'a.nc', 'G0 X0\n', {});
    assert.deepEqual(model.get().gcode, { loaded: true, name: 'a.nc', text: 'G0 X0\n' });
    socket.receive('gcode:unload');
    assert.equal(model.get().gcode.loaded, false);
});

test('console lines from both directions are recorded without line endings', () => {
    const { model, socket } = setupOpen();
    socket.receive('serialport:write', 'G0 X0\n', { source: 'client' });
    socket.receive('serialport:read', 'ok');
    assert.deepEqual(model.get().messages.map(({ dir, text }) => [dir, text]), [['out', 'G0 X0'], ['in', 'ok']]);
});

test('a transport loss re-attaches to the port after reconnecting', () => {
    const { connection, model, socket } = setupOpen();

    socket.receive('disconnect', 'transport close');
    assert.equal(model.get().connection.status, 'restoring');
    assert.equal(connection.isOpen(), false, 'no commands while restoring');
    assert.equal(connection.command('homing'), false);

    socket.receive('connect');
    const [, port, callback] = socket.lastEmit('attach');
    assert.equal(port, '/dev/ttyUSB0');
    callback(null);

    assert.equal(model.get().connection.status, 'open');
    assert.equal(model.get().connection.port, '/dev/ttyUSB0');
    assert.equal(connection.isOpen(), true);
});

test('a failed re-attach closes the connection and marks it lost', () => {
    const { model, socket } = setupOpen();
    model.patch('workflow', { state: 'running' });
    socket.receive('disconnect', 'ping timeout');
    socket.receive('connect');
    const callback = socket.lastEmit('attach')[2];
    callback(new Error('Serial port "/dev/ttyUSB0" not accessible'));

    assert.equal(model.get().connection.status, 'closed');
    assert.equal(model.get().connection.lost, true);
    assert.equal(model.get().workflow.state, 'idle', 'machine state is cleared');
});

test('an explicit disconnect does not re-attach', () => {
    const { model, socket } = setupOpen();
    socket.receive('disconnect', 'io server disconnect');
    assert.equal(model.get().connection.status, 'closed');
    socket.receive('connect');
    assert.equal(socket.lastEmit('attach'), undefined);
});

test('a lost port is reported as lost', () => {
    const { model, socket } = setupOpen();
    socket.receive('serialport:close', { port: '/dev/ttyUSB0', inuse: false, lost: true });
    assert.equal(model.get().connection.status, 'closed');
    assert.equal(model.get().connection.lost, true);
});

test('a requested close is not reported as lost', () => {
    const { connection, model, socket } = setupOpen();
    connection.close();
    assert.equal(socket.lastEmit('close')[1], '/dev/ttyUSB0');
    socket.receive('serialport:close', { port: '/dev/ttyUSB0', inuse: false, lost: false });
    assert.equal(model.get().connection.lost, false);
    assert.equal(connection.isOpen(), false);
});

test('events from a replaced socket are ignored', () => {
    const { connection, model, sockets } = setup();
    connection.connect('one');
    connection.connect('two');
    assert.equal(sockets[0].disconnected, true);
    sockets[0].receive('workflow:state', 'running');
    assert.equal(model.get().workflow.state, 'idle');
});

test('a lost connection stays lost while reconnecting and can be dismissed', () => {
    const { connection, model, socket } = setupOpen();
    socket.receive('serialport:close', { port: '/dev/ttyUSB0', inuse: false, lost: true });

    connection.open('/dev/ttyUSB0', { controllerType: 'Grbl', baudrate: 115200 });
    assert.equal(model.get().connection.status, 'opening');
    assert.equal(model.get().connection.lost, true, 'still lost until the port is open');

    socket.lastEmit('open')[3]({});
    assert.equal(model.get().connection.status, 'closed');
    assert.equal(model.get().connection.lost, true);

    connection.dismissLost();
    assert.equal(model.get().connection.lost, false);
    assert.equal(model.get().connection.error, '');
});

test('reconnecting after a loss clears the lost mark once the port is open', () => {
    const { connection, model, socket } = setupOpen();
    socket.receive('serialport:close', { port: '/dev/ttyUSB0', lost: true });
    connection.open('/dev/ttyUSB0', { controllerType: 'Grbl', baudrate: 115200 });
    socket.receive('serialport:open', { port: '/dev/ttyUSB0', baudrate: 115200, controllerType: 'Grbl' });
    assert.equal(model.get().connection.lost, false);
    assert.equal(model.get().connection.status, 'open');
});

test('leave disconnects only this device: no close, a fresh socket, no re-attach', () => {
    const { connection, model, sockets } = setupOpen();
    const first = sockets[0];

    connection.leave();

    assert.equal(first.disconnected, true, 'the old socket is dropped, so the server removes this client');
    assert.equal(first.lastEmit('close'), undefined, 'the port is not closed for others');
    assert.equal(model.get().connection.status, 'closed');
    assert.equal(model.get().connection.lost, false);
    assert.equal(connection.isOpen(), false);

    const second = sockets[1];
    assert.equal(second.options.query, 'token=tok', 'reconnects with the same token');
    second.receive('connect');
    assert.equal(second.lastEmit('attach'), undefined, 'does not re-attach to the port');
    assert.equal(model.get().server.status, 'connected');
});
