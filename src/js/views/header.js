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
import { t } from '../i18n.js';

/**
 * @brief Works out the text and color of the state pill.
 * @param server - the server slice of the model
 * @param connection - the connection slice of the model
 * @param machine - the machine slice of the model
 * @return { text, tone } where tone is 'ok', 'warn', 'danger' or 'muted'
 */
export function describeStatus(server, connection, machine) {
    if (connection.status === 'restoring') {
        return { text: t('Reconnecting'), tone: 'warn' };
    }
    if (server.status !== 'connected') {
        return server.status === 'connecting' ? { text: t('Connecting'), tone: 'muted' } : { text: t('No server'), tone: 'danger' };
    }
    if (connection.status === 'opening') {
        return { text: t('Connecting'), tone: 'muted' };
    }
    if (connection.status !== 'open') {
        return connection.lost ? { text: t('Connection lost'), tone: 'danger' } : { text: t('Offline'), tone: 'muted' };
    }
    switch (machine.activeState) {
    case ACTIVE_STATE.ALARM:
        return { text: stateName(machine.activeState), tone: 'danger' };
    case ACTIVE_STATE.HOLD:
    case ACTIVE_STATE.DOOR:
        return { text: stateName(machine.activeState), tone: 'warn' };
    case ACTIVE_STATE.SLEEP:
        return { text: stateName(machine.activeState), tone: 'muted' };
    case ACTIVE_STATE.UNKNOWN:
        return { text: t('Connected'), tone: 'ok' };
    default:
        return { text: stateName(machine.activeState), tone: 'ok' };
    }
}

/**
 * @brief Names a machine state in the current language.
 * @param state - Grbl's state name, e.g. 'Idle'
 * @return the translated name, or the state as reported when it is not a known one
 */
export function stateName(state) {
    switch (state) {
    case 'Idle': return t('Idle');
    case 'Run': return t('Run');
    case 'Hold': return t('Hold');
    case 'Jog': return t('Jog');
    case 'Alarm': return t('Alarm');
    case 'Door': return t('Door');
    case 'Check': return t('Check');
    case 'Home': return t('Home');
    case 'Sleep': return t('Sleep');
    default: return state;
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
            text: t('Job running, controls locked'),
            detail: t('Jogging, zeroing and other commands are locked while the job runs.'),
            tone: 'muted'
        };
    }
    if (workflow.state === 'paused') {
        return {
            text: t('Job paused, controls locked'),
            detail: t('Locked while the job is paused, so nothing runs in the middle of the program when it resumes.'),
            tone: 'warn'
        };
    }
    switch (machine.activeState) {
    case ACTIVE_STATE.ALARM:
        return {
            text: t('Home, or unlock'),
            detail: t('The machine is in alarm. Home it, or unlock it if you are sure of its position.'),
            tone: 'danger'
        };
    case ACTIVE_STATE.HOLD:
        return {
            text: t('Resume or reset'),
            detail: t('Stopped by a feed hold. Resume continues; Reset cancels what was running.'),
            tone: 'warn'
        };
    case ACTIVE_STATE.DOOR:
        return {
            text: t('Close the door, then resume'),
            detail: t('The safety door is open. Close it, then press Resume; Reset cancels what was running.'),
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
 * @param options.fullscreen - the full screen controller from createFullscreen()
 * @param options.settings - the settings store (fullscreen)
 * @param options.root - the document
 */
export function mountHeader({ model, connection, fullscreen, settings, root = document }) {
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
    if (fullscreen) {
        mountFullscreenButton($('#header-fullscreen', root), fullscreen, settings);
    }
}

const ENTER_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
const LEAVE_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>';

/**
 * @brief Wires up the full screen button in the header.
 *
 * The button enters or leaves full screen and keeps the choice as the
 * per-device setting: while on, after switching apps the next tap returns
 * to full screen (see fullscreen.js). Hidden where the browser
 * doesn't allow full screen (e.g. Safari on iPhone).
 *
 * @param button - the header button
 * @param fullscreen - the full screen controller
 * @param settings - the settings store (fullscreen)
 */
function mountFullscreenButton(button, fullscreen, settings) {
    if (!fullscreen.supported) {
        button.hidden = true;
        return;
    }
    button.hidden = false;

    // The icon shows what the page is now; after the system left full screen
    // (switching apps) a tap on it goes back rather than switching off.
    function render() {
        const on = fullscreen.isActive();
        button.setAttribute('aria-pressed', on ? 'true' : 'false');
        button.title = on ? t('Leave full screen') : t('Full screen (stays on after switching apps)');
        button.innerHTML = on ? LEAVE_ICON : ENTER_ICON;
    }

    button.addEventListener('click', () => fullscreen.setEnabled(!fullscreen.isActive()));
    settings.subscribe(render);
    fullscreen.subscribe(render);
    render();
}
