/*
 * Header: machine state pill, connection label, Reset while connected, and
 * Unlock during an alarm.
 */

import { $ } from '../dom.js';
import { ACTIVE_STATE } from '../controller-state.js';
import { shortPortLabel } from '../ports.js';

/**
 * @brief Works out the text and color of the state pill.
 * @param server - the server slice of the model
 * @param connection - the connection slice of the model
 * @param machine - the machine slice of the model
 * @return { text, tone } where tone is 'ok', 'warn', 'danger' or 'muted'
 */
export function describeStatus(server, connection, machine) {
    if (connection.status === 'restoring') {
        return { text: 'Reconnecting', tone: 'warn' };
    }
    if (server.status !== 'connected') {
        return server.status === 'connecting' ? { text: 'Connecting', tone: 'muted' } : { text: 'No server', tone: 'danger' };
    }
    if (connection.status === 'opening') {
        return { text: 'Connecting', tone: 'muted' };
    }
    if (connection.status !== 'open') {
        return connection.lost ? { text: 'Connection lost', tone: 'danger' } : { text: 'Offline', tone: 'muted' };
    }
    switch (machine.activeState) {
    case ACTIVE_STATE.ALARM:
        return { text: 'Alarm', tone: 'danger' };
    case ACTIVE_STATE.HOLD:
    case ACTIVE_STATE.DOOR:
        return { text: machine.activeState, tone: 'warn' };
    case ACTIVE_STATE.SLEEP:
        return { text: 'Sleep', tone: 'muted' };
    case ACTIVE_STATE.UNKNOWN:
        return { text: 'Connected', tone: 'ok' };
    default:
        return { text: machine.activeState, tone: 'ok' };
    }
}

/**
 * @brief Builds the connection label shown next to the pill.
 * @param connection - the connection slice of the model
 * @param configuredPorts - the ports entry of .cncrc, for port names
 * @return e.g. 'Grbl · AnoleX 3030 Pro' or 'Grbl · ttyUSB0', or '' when not connected
 */
export function describePort(connection, configuredPorts = []) {
    if (connection.status !== 'open' && connection.status !== 'restoring') {
        return '';
    }
    return [connection.controllerType, shortPortLabel(connection.port, configuredPorts)].filter(Boolean).join(' · ');
}

/**
 * @brief Connects the header to the model.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.root - the document
 */
export function mountHeader({ model, connection, root = document }) {
    const pill = $('#state-pill', root);
    const portLabel = $('#port-label', root);
    const actions = $('#header-actions', root);
    const unlockButton = $('#header-unlock', root);

    $('#header-reset', root).addEventListener('click', () => connection.command('reset'));
    unlockButton.addEventListener('click', () => connection.command('unlock'));

    /**
     * @brief Updates the header from the model.
     */
    function render() {
        const { server, connection: conn, machine } = model.get();
        const { text, tone } = describeStatus(server, conn, machine);
        pill.textContent = text;
        pill.className = `pill ${tone}`;
        portLabel.textContent = describePort(conn, server.configuredPorts);
        actions.hidden = conn.status !== 'open';
        unlockButton.hidden = machine.activeState !== ACTIVE_STATE.ALARM;
    }

    model.subscribe(['server', 'connection', 'machine'], render);
    render();
}
