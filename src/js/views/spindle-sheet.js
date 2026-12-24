/*
 * The spindle and coolant sheet, opened from the Spindle button on the
 * modal state card: start and stop the spindle at a set speed, and switch
 * coolant, outside a job. The rules are in spindle.js.
 *
 * The buttons follow the machine's state: Start only while the spindle is
 * off, Stop only while it runs, and the same for coolant. While the
 * spindle runs, letting go of the speed slider (or entering a speed) sends
 * the new speed at once. After a command the buttons wait until the
 * machine reports the change (cncjs asks Grbl every half second), so a
 * second tap can't send it twice.
 */

import { $ } from '../dom.js';
import { createDragSlider } from './drag-slider.js';
import {
    DEFAULT_SPINDLE_SPEED, readSpindleSpeed, spindleAvailability, spindleCommands, spindleControls,
    spindleSliderRange, spindleSpeedCommands, spindleState
} from '../spindle.js';
import { t } from '../i18n.js';

/** How long the buttons wait for the machine to report a change, ms. */
const PENDING_TIMEOUT = 3000;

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
    const startButton = $('#spindle-start', root);
    const stopButton = $('#spindle-stop', root);
    const floodButton = $('#coolant-flood', root);
    const mistButton = $('#coolant-mist', root);
    const coolantOffButton = $('#coolant-off', root);

    let slider = null;
    // A command waiting for the machine to report it: { done(state), timer }.
    let pending = null;
    // The speed the machine reported last: the field and slider follow only
    // a new report, so a speed being dragged or typed isn't overwritten.
    let reportedSpeed = null;

    /**
     * @brief Returns a Grbl setting as a number, or 0 on another controller.
     * @param name - e.g. '$30'
     */
    function grblSetting(name) {
        const { settings: controller, connection: conn } = model.get();
        return conn.controllerType === 'Grbl' ? Number(controller?.settings?.[name]) || 0 : 0;
    }

    const maxSpeed = () => grblSetting('$30');

    /**
     * @brief Builds the speed slider for the controller's range.
     * @param speed - the speed to show
     */
    function buildSlider(speed) {
        const range = spindleSliderRange(maxSpeed(), grblSetting('$31'), [speed]);
        slider = createDragSlider({
            label: t('Spindle speed'),
            ...range,
            format: (v) => `${v} rpm`,
            onInput: (v) => {
                speedInput.value = String(v);
                render();
            },
            onCommit: (v) => {
                speedInput.value = String(v);
                changeRunningSpeed();
            }
        });
        slider.setValue(speed);
        $('#spindle-slider', root).replaceChildren(slider.element);
    }

    /**
     * @brief Shows the state and enables the buttons that fit it.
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
        if (pending && pending.done(state)) {
            clearTimeout(pending.timer);
            pending = null;
        }
        const spindleText = state.on
            ? (state.direction === 'cw' ? t('Spindle on, clockwise, S{{speed}}', { speed: state.speed }) : t('Spindle on, counter-clockwise, S{{speed}}', { speed: state.speed }))
            : t('Spindle off');
        const coolantText = state.flood && state.mist ? t('coolant flood and mist')
            : state.flood ? t('coolant flood')
                : state.mist ? t('coolant mist') : t('coolant off');
        status.textContent = `${spindleText} · ${coolantText}`;
        const { allowed, reason } = spindleAvailability({ workflow: workflow.state, activeState: machine.activeState, connected });
        lock.hidden = allowed;
        lock.textContent = reason;
        const controls = spindleControls(state, allowed && !pending);
        const max = maxSpeed();
        const { problem } = readSpindleSpeed(speedInput.value, max);
        startButton.disabled = !controls.start || Boolean(problem);
        stopButton.disabled = !controls.stop;
        floodButton.disabled = !controls.flood;
        mistButton.disabled = !controls.mist;
        coolantOffButton.disabled = !controls.coolantOff;
        // Off while a change is on its way, so the knob doesn't jump back and forth.
        slider?.setDisabled(!allowed || Boolean(pending));
        speedInput.disabled = !allowed;
        if (state.on && state.speed !== reportedSpeed && !slider?.dragging() && document.activeElement !== speedInput) {
            speedInput.value = String(state.speed);
            slider?.setValue(state.speed);
        }
        reportedSpeed = state.speed;
        speedNote.textContent = problem
            || (controls.liveSpeed ? t('The spindle is running: a new speed is sent when you let go of the slider.') : '')
            || (max ? t('Up to {{max}} rpm ($30).', { max }) : '');
        speedNote.classList.toggle('error-text', Boolean(problem));
    }

    /**
     * @brief Sends lines, if the machine still allows it, and waits for the change.
     * @param lines - the G-code
     * @param done - (state) => true once the machine reports the change
     */
    function send(lines, done) {
        const { machine, connection: conn, workflow } = model.get();
        if (pending || lines.length === 0
            || !spindleAvailability({ workflow: workflow.state, activeState: machine.activeState, connected: conn.status === 'open' }).allowed) {
            return;
        }
        connection.gcode(lines);
        pending = {
            done,
            timer: setTimeout(() => {
                pending = null;
                render();
            }, PENDING_TIMEOUT)
        };
        render();
    }

    /**
     * @brief Sends the typed or dragged speed to the running spindle.
     */
    function changeRunningSpeed() {
        const state = spindleState(model.get().machine);
        const { speed } = readSpindleSpeed(speedInput.value, maxSpeed());
        if (!state.on || speed === null || speed === state.speed) {
            render();
            return;
        }
        settings.update({ spindleSpeed: speed });
        send(spindleSpeedCommands(state, speed), (s) => s.speed === speed);
    }

    openButton.addEventListener('click', () => {
        const state = spindleState(model.get().machine);
        const speed = state.speed > 0 ? state.speed : (settings.get().spindleSpeed || DEFAULT_SPINDLE_SPEED);
        speedInput.value = String(speed);
        reportedSpeed = state.speed;
        buildSlider(speed);
        dialog.showModal();
        render();
    });

    speedInput.addEventListener('input', () => {
        const { speed } = readSpindleSpeed(speedInput.value, maxSpeed());
        if (speed !== null) {
            slider?.setValue(speed);
        }
        render();
    });
    // Enter or leaving the field: a new speed for the running spindle.
    speedInput.addEventListener('change', changeRunningSpeed);
    speedInput.addEventListener('keydown', (event) => {
        // Enter would submit the form and close the sheet.
        if (event.key === 'Enter') {
            event.preventDefault();
            changeRunningSpeed();
        }
    });

    startButton.addEventListener('click', async () => {
        const { speed } = readSpindleSpeed(speedInput.value, maxSpeed());
        if (speed === null) {
            return;
        }
        const ok = await confirm.ask({
            title: t('Start the spindle?'),
            message: t('The spindle starts clockwise at {{speed}} rpm. Check that the tool is clamped and nothing is in its way.', { speed }),
            confirmLabel: t('Start'),
        });
        if (ok) {
            settings.update({ spindleSpeed: speed });
            send(spindleCommands('start', speed), (s) => s.on);
        }
    });
    stopButton.addEventListener('click', () => send(spindleCommands('stop'), (s) => !s.on));
    floodButton.addEventListener('click', () => send(spindleCommands('flood'), (s) => s.flood));
    mistButton.addEventListener('click', () => send(spindleCommands('mist'), (s) => s.mist));
    coolantOffButton.addEventListener('click', () => send(spindleCommands('coolantOff'), (s) => !s.flood && !s.mist));
    dialog.addEventListener('close', () => {
        clearTimeout(pending?.timer);
        pending = null;
    });

    model.subscribe(['machine', 'connection', 'workflow', 'settings'], render);
    render();
}
