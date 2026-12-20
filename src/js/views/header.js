/*
 * Header: machine state pill, connection label, Reset while connected,
 * Unlock during an alarm, and Resume after a feed hold outside a job.
 *
 * When something needs explaining (a job locks the controls, an alarm, a
 * hold), a short notice takes the place of the connection label, so it is
 * visible on every tab; the full text is in its tooltip.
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
 * @brief Works out the notice shown in place of the connection label.
 *
 * Only states that need an explanation or an action get one. Short states
 * that end on their own (Run after Go to, Home, Jog) get none: the pill shows
 * them and the locked buttons are greyed out.
 *
 * @param connection - the connection slice of the model
 * @param machine - the machine slice of the model
 * @param workflow - the workflow slice of the model
 * @return { text, detail, tone }, or null for none
 */
export function describeNotice(connection, machine, workflow) {
    if (connection.status !== 'open') {
        return null;
    }
    if (workflow.state === 'running') {
        return {
            text: 'Job running, controls locked',
            detail: 'Jogging, zeroing and other commands are locked while the job runs.',
            tone: 'muted'
        };
    }
    if (workflow.state === 'paused') {
        return {
            text: 'Job paused, controls locked',
            detail: 'Locked while the job is paused, so nothing runs in the middle of the program when it resumes.',
            tone: 'warn'
        };
    }
    switch (machine.activeState) {
    case ACTIVE_STATE.ALARM:
        return {
            text: 'Home, or unlock',
            detail: 'The machine is in alarm. Home it, or unlock it if you are sure of its position.',
            tone: 'danger'
        };
    case ACTIVE_STATE.HOLD:
        return {
            text: 'Resume or reset',
            detail: 'Stopped by a feed hold. Resume continues; Reset cancels what was running.',
            tone: 'warn'
        };
    case ACTIVE_STATE.DOOR:
        return {
            text: 'Close the door, then resume',
            detail: 'The safety door is open. Close it, then press Resume; Reset cancels what was running.',
            tone: 'warn'
        };
    default:
        return null;
    }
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
    const resumeButton = $('#header-resume', root);

    $('#header-reset', root).addEventListener('click', () => connection.command('reset'));
    unlockButton.addEventListener('click', () => connection.command('unlock'));
    resumeButton.addEventListener('click', () => connection.command('cyclestart'));

    /**
     * @brief Updates the header from the model.
     */
    function render() {
        const { server, connection: conn, machine, workflow } = model.get();
        const { text, tone } = describeStatus(server, conn, machine);
        pill.textContent = text;
        pill.className = `pill ${tone}`;

        const port = describePort(conn, server.configuredPorts);
        const notice = describeNotice(conn, machine, workflow);
        portLabel.textContent = notice ? notice.text : port;
        portLabel.className = notice ? `label port-label notice ${notice.tone}` : 'label port-label';
        portLabel.title = notice ? `${notice.detail}\n${port}` : port;

        actions.hidden = conn.status !== 'open';
        unlockButton.hidden = machine.activeState !== ACTIVE_STATE.ALARM;
        // A paused job is resumed from the Run tab (gcode:resume); this is for a hold outside a job.
        resumeButton.hidden = workflow.state !== 'idle'
            || (machine.activeState !== ACTIVE_STATE.HOLD && machine.activeState !== ACTIVE_STATE.DOOR);
    }

    model.subscribe(['server', 'connection', 'machine', 'workflow'], render);
    render();
}
