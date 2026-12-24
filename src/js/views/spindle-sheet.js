/*
 * The spindle and coolant sheet, opened from the Spindle button on the
 * modal state card: start and stop the spindle at a set speed, and switch
 * coolant, outside a job. The rules are in spindle.js.
 */

import { $ } from '../dom.js';
import { DEFAULT_SPINDLE_SPEED, readSpindleSpeed, spindleAvailability, spindleCommands, spindleState } from '../spindle.js';

/**
 * @brief Wires up the spindle and coolant sheet.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection, to send G-code
 * @param options.settings - the settings store (spindleSpeed, the last speed used on this device)
 * @param options.confirm - the confirmation dialog, asked before the spindle starts
 * @param options.root - the document
 */
export function mountSpindleSheet({ model, connection, settings, confirm, root = document }) {
    const dialog = $('#spindle-dialog', root);
    const openButton = $('#spindle-open', root);
    const status = $('#spindle-status', root);
    const lock = $('#spindle-lock', root);
    const speedInput = $('#spindle-speed', root);
    const speedNote = $('#spindle-speed-note', root);
    const actionButtons = ['#spindle-start', '#spindle-stop', '#coolant-flood', '#coolant-mist', '#coolant-off'].map((id) => $(id, root));
    const [startButton, stopButton, floodButton, mistButton, coolantOffButton] = actionButtons;

    /**
     * @brief Returns the controller's maximum spindle speed (Grbl $30), or 0.
     */
    function maxSpeed() {
        const { settings: controller, connection: conn } = model.get();
        return conn.controllerType === 'Grbl' ? Number(controller?.settings?.$30) || 0 : 0;
    }

    /**
     * @brief Shows the state and enables the buttons that may be used now.
     */
    function render() {
        const { machine, connection: conn, workflow } = model.get();
        const connected = conn.status === 'open';
        // During a job the sheet can't do anything, and the modal card has
        // the actual feed and speed to show, so the button makes room.
        const inJob = workflow.state === 'running' || workflow.state === 'paused';
        openButton.hidden = !connected || inJob;
        if (!dialog.open) {
            return;
        }
        const state = spindleState(machine);
        const spindleText = state.on
            ? `Spindle on, ${state.direction === 'cw' ? 'clockwise' : 'counter-clockwise'}, S${state.speed}`
            : 'Spindle off';
        const coolantText = state.flood || state.mist
            ? `coolant ${[state.flood && 'flood', state.mist && 'mist'].filter(Boolean).join(' and ')}`
            : 'coolant off';
        status.textContent = `${spindleText} · ${coolantText}`;
        const { allowed, reason } = spindleAvailability({ workflow: workflow.state, activeState: machine.activeState, connected });
        lock.hidden = allowed;
        lock.textContent = reason;
        for (const button of actionButtons) {
            button.disabled = !allowed;
        }
        const max = maxSpeed();
        const { problem } = readSpindleSpeed(speedInput.value, max);
        speedNote.textContent = problem || (max ? `Up to ${max} rpm ($30).` : '');
        speedNote.classList.toggle('error-text', Boolean(problem));
        startButton.disabled = !allowed || Boolean(problem);
    }

    /**
     * @brief Sends the lines for a button, if the machine still allows it.
     * @param lines - the G-code
     */
    function send(lines) {
        const { machine, connection: conn, workflow } = model.get();
        if (spindleAvailability({ workflow: workflow.state, activeState: machine.activeState, connected: conn.status === 'open' }).allowed) {
            connection.gcode(lines);
        }
    }

    openButton.addEventListener('click', () => {
        const state = spindleState(model.get().machine);
        speedInput.value = String(state.speed > 0 ? state.speed : (settings.get().spindleSpeed || DEFAULT_SPINDLE_SPEED));
        dialog.showModal();
        render();
    });

    speedInput.addEventListener('input', render);

    startButton.addEventListener('click', async () => {
        const { speed } = readSpindleSpeed(speedInput.value, maxSpeed());
        if (speed === null) {
            return;
        }
        const ok = await confirm.ask({
            title: 'Start the spindle?',
            message: `The spindle starts clockwise at ${speed} rpm. Check that the tool is clamped and nothing is in its way.`,
            confirmLabel: 'Start',
        });
        if (ok) {
            settings.update({ spindleSpeed: speed });
            send(spindleCommands('start', speed));
        }
    });
    stopButton.addEventListener('click', () => send(spindleCommands('stop')));
    floodButton.addEventListener('click', () => send(spindleCommands('flood')));
    mistButton.addEventListener('click', () => send(spindleCommands('mist')));
    coolantOffButton.addEventListener('click', () => send(spindleCommands('coolantOff')));

    model.subscribe(['machine', 'connection', 'workflow', 'settings'], render);
    render();
}
