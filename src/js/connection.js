/*
 * Adapter between the cncjs server and the machine model.
 *
 * It owns the Socket.IO connection, keeps the model up to date from the
 * server's events, and offers the few calls the views need to talk to the
 * machine. It follows the cncjs client (src/app/lib/controller/Controller.js)
 * where behavior matters:
 *
 * - After a transport loss (network drop, tablet asleep), Socket.IO
 *   reconnects by itself. If a serial port was open, the adapter re-attaches
 *   to it with the server's `attach` event instead of opening it again.
 * - An explicit disconnect by the client or the server does not re-attach.
 * - A serial port closed with `lost: true` was lost (power, cable), not
 *   closed on request; the UI asks the operator to check the machine and
 *   reconnect by hand.
 *
 * Commands are refused unless the port is open, so nothing is sent while
 * the connection is being restored.
 */

import { normalizeControllerState } from './controller-state.js';
import { t } from './i18n.js';

const EXPLICIT_DISCONNECT_REASONS = ['io client disconnect', 'io server disconnect'];

/**
 * @brief Turns an error from the server into text for the operator.
 *
 * cncjs answers a failed open with an Error object, but Socket.IO 2 sends it
 * as JSON, which drops the message and leaves an empty object. In that case
 * a general explanation is shown instead.
 *
 * @param err - the error as received: a string, an object with message or msg, or an empty object
 * @param port - the port that failed to open
 * @return a readable message
 */
export function describeOpenError(err, port) {
    const text = typeof err === 'string' ? err : (err?.message || err?.msg || '');
    if (text && text !== '[object Object]') {
        return text;
    }
    return t('Could not open {{value}}. Check that the controller is powered and connected, and that no other program is using the port.', { value: port || t('the serial port') });
}

export class CncConnection {
    /**
     * @brief Creates the adapter.
     * @param options.io - the Socket.IO client; cncjs serves it as the global `io`
     * @param options.model - the machine model to keep up to date
     * @param options.socketPath - where cncjs serves Socket.IO, e.g. '/cnc/socket.io' (see cnc-root.js)
     */
    constructor({ io, model, socketPath = '/socket.io' }) {
        this.io = io;
        this.model = model;
        this.socketPath = socketPath;
        this.socket = null;
        // Port this client is subscribed to on the server.
        this.attachedPort = '';
        // Port to re-attach after Socket.IO reconnects; '' when nothing is pending.
        this.pendingAttachPort = '';
    }

    /**
     * @brief Opens the Socket.IO connection to the cncjs server.
     * @param token - session token from signIn()
     */
    connect(token) {
        this.disconnect();
        this.token = token;
        const socket = this.io.connect('', { path: this.socketPath, query: 'token=' + token });
        this.socket = socket;
        this.model.patch('server', { status: 'connecting', reason: '' });

        // Ignore events from a socket that has since been replaced.
        const on = (eventName, handler) => {
            socket.on(eventName, (...args) => {
                if (this.socket === socket) {
                    handler(...args);
                }
            });
        };

        on('connect', () => this.onConnect(socket));
        on('disconnect', (reason) => this.onDisconnect(reason));
        on('connect_error', (err) => this.model.patch('server', { status: 'disconnected', reason: String(err?.message || err) }));
        on('error', (err) => this.model.patch('server', { status: 'error', reason: String(err?.message || err) }));
        on('startup', (data) => this.onStartup(data));
        on('serialport:list', (ports) => this.model.set('ports', Array.isArray(ports) ? ports : []));
        on('serialport:change', () => this.listPorts());
        on('serialport:open', (options) => this.onSerialPortOpen(options));
        on('serialport:close', (options) => this.onSerialPortClose(options));
        on('serialport:error', (options) => this.onSerialPortError(options));
        on('controller:state', (type, state) => this.model.set('machine', normalizeControllerState(type, state)));
        on('controller:settings', (type, settings) => this.model.set('settings', { ...settings }));
        on('workflow:state', (state) => this.model.patch('workflow', { state }));
        on('sender:status', (status) => this.model.patch('sender', { ...status }));
        on('gcode:load', (name, gcode) => this.model.set('gcode', { loaded: true, name, text: gcode }));
        on('gcode:unload', () => this.model.set('gcode', { loaded: false, name: '', text: '' }));
        on('serialport:read', (line) => this.model.addMessage('in', String(line).trimEnd()));
        on('serialport:write', (data) => this.model.addMessage('out', String(data).trimEnd()));
    }

    /**
     * @brief Closes the Socket.IO connection on purpose; nothing is re-attached.
     */
    disconnect() {
        const { socket } = this;
        this.socket = null;
        this.attachedPort = '';
        this.pendingAttachPort = '';
        if (socket) {
            socket.removeAllListeners?.();
            socket.disconnect?.();
        }
    }

    /**
     * @brief Handles a (re)connected socket and re-attaches to the port that was open.
     * @param socket - the socket that connected
     */
    onConnect(socket) {
        this.model.patch('server', { status: 'connected', reason: '' });
        const port = this.pendingAttachPort;
        if (!port) {
            return;
        }
        socket.emit('attach', port, (err) => {
            // A newer disconnect or a close may have replaced this request.
            if (this.socket !== socket || this.pendingAttachPort !== port) {
                return;
            }
            this.pendingAttachPort = '';
            if (err) {
                // The port went away while this client was disconnected.
                this.attachedPort = '';
                this.model.resetMachine();
                this.model.patch('connection', { status: 'closed', port, lost: true, error: '' });
                return;
            }
            this.attachedPort = port;
            this.model.patch('connection', { status: 'open', lost: false, error: '' });
        });
    }

    /**
     * @brief Handles a lost socket; schedules a re-attach unless the disconnect was explicit.
     * @param reason - the reason Socket.IO gives for the disconnect
     */
    onDisconnect(reason) {
        this.model.patch('server', { status: 'disconnected', reason: String(reason || '') });
        const port = this.attachedPort || this.pendingAttachPort;
        this.attachedPort = '';
        if (port && !EXPLICIT_DISCONNECT_REASONS.includes(reason)) {
            this.pendingAttachPort = port;
            this.model.patch('connection', { status: 'restoring' });
            return;
        }
        this.pendingAttachPort = '';
        if (port) {
            this.model.resetMachine();
            this.model.patch('connection', { status: 'closed', lost: false, error: '' });
        }
    }

    /**
     * @brief Stores what the server reports on connect and asks for the port list.
     * @param data - { loadedControllers, baudrates, ports } from the server
     */
    onStartup(data) {
        const { loadedControllers, baudrates, ports } = { ...data };
        this.model.patch('server', {
            controllers: Array.isArray(loadedControllers) ? loadedControllers : [],
            baudrates: Array.isArray(baudrates) ? baudrates : [],
            configuredPorts: Array.isArray(ports) ? ports : []
        });
        this.listPorts();
    }

    /**
     * @brief Records a port that opened for this client.
     * @param options - { port, baudrate, controllerType } from the server
     */
    onSerialPortOpen(options) {
        const { port, baudrate, controllerType } = { ...options };
        this.attachedPort = port;
        this.pendingAttachPort = '';
        this.model.patch('connection', { status: 'open', port, baudrate, controllerType, lost: false, error: '' });
    }

    /**
     * @brief Records a port that closed, on request or because it was lost.
     * @param options - { port, lost } from the server
     */
    onSerialPortClose(options) {
        const { port, lost } = { ...options };
        this.attachedPort = '';
        this.pendingAttachPort = '';
        this.model.resetMachine();
        this.model.patch('connection', { status: 'closed', port: port || this.model.get().connection.port, lost: !!lost, error: '' });
    }

    /**
     * @brief Records a port that failed to open.
     * @param options - { err, port } from the server
     */
    onSerialPortError(options) {
        const { err, port } = { ...options };
        this.model.patch('connection', { status: 'closed', port, error: describeOpenError(err, port) });
    }

    /**
     * @brief Asks the server for the list of serial ports; the answer arrives as `serialport:list`.
     */
    listPorts() {
        this.socket?.emit('list');
    }

    /**
     * @brief Opens a serial port, or joins it if another client already opened it.
     * @param port - port path, e.g. '/dev/ttyUSB0'
     * @param options.controllerType - 'Grbl', 'Marlin', 'Smoothie' or 'TinyG'
     * @param options.baudrate - baud rate, e.g. 115200
     * @param options.rtscts - whether to use hardware flow control
     */
    open(port, { controllerType, baudrate, rtscts = false }) {
        if (!this.socket || !port) {
            return;
        }
        // A lost connection stays marked as lost until the port is open again.
        this.model.patch('connection', { status: 'opening', port, controllerType, baudrate, error: '' });
        this.socket.emit('open', port, { controllerType, baudrate: Number(baudrate), rtscts }, (err) => {
            if (err) {
                this.model.patch('connection', { status: 'closed', error: describeOpenError(err, port) });
            }
        });
    }

    /**
     * @brief Gives up on a lost connection, so a different port can be chosen.
     */
    dismissLost() {
        const { status } = this.model.get().connection;
        if (status === 'closed') {
            this.model.patch('connection', { lost: false, error: '' });
        }
    }

    /**
     * @brief Disconnects this device from the machine; the port stays open for other clients.
     *
     * cncjs has no event for leaving a port while keeping the Socket.IO
     * connection: it removes a client from a port only when its socket
     * disconnects. So this drops the socket and connects a new one without
     * re-attaching. The full cncjs UI, pendants and other devices keep working.
     */
    leave() {
        if (!this.socket) {
            return;
        }
        const { token } = this;
        this.disconnect();
        this.model.resetMachine();
        this.model.patch('connection', { status: 'closed', lost: false, error: '' });
        this.connect(token);
    }

    /**
     * @brief Closes the serial port on the server, for every client using it.
     *
     * This is what cncjs's own Close does: the server closes the port and
     * removes the controller, so the full cncjs UI, pendants and other devices
     * lose the machine too. Use leave() to disconnect only this device.
     */
    close() {
        const port = this.attachedPort;
        if (!this.socket || !port) {
            return;
        }
        this.socket.emit('close', port, () => {});
    }

    /**
     * @brief Returns whether commands can be sent, i.e. a port is open and not being restored.
     * @return true when the port is open
     */
    isOpen() {
        return !!(this.socket && this.attachedPort && this.model.get().connection.status === 'open');
    }

    /**
     * @brief Sends a cncjs controller command, e.g. 'homing', 'gcode:start' or 'feedOverride'.
     * @param cmd - command name as understood by the cncjs controller
     * @param args - command arguments
     * @return true when the command was sent, false when no port is open
     */
    command(cmd, ...args) {
        if (!this.isOpen()) {
            return false;
        }
        this.socket.emit('command', this.attachedPort, cmd, ...args);
        return true;
    }

    /**
     * @brief Sends G-code through the cncjs feeder, the same path the cncjs MDI and macros use.
     * @param lines - one line or an array of lines
     * @return true when sent, false when no port is open
     */
    gcode(lines) {
        return this.command('gcode', lines);
    }

    /**
     * @brief Writes one line straight to the controller, like the cncjs Console.
     *
     * Unlike gcode(), this does not go through the feeder: the controller sees
     * it at once, $ commands work in alarm (the feeder drops lines then), and
     * cncjs passes on the replies it otherwise hides, such as the $G parser state.
     *
     * @param line - the line, without a line ending
     * @return false when no port is open
     */
    writeln(line) {
        if (!this.isOpen()) {
            return false;
        }
        this.socket.emit('writeln', this.attachedPort, line, { source: 'client' });
        return true;
    }
}
