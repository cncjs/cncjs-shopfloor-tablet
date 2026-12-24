/*
 * Jog panel: work offset, position readout, Zero / Home / Go to X0 Y0, step
 * sizes, the mm / in switch, the jog pad, and the set-position dialog with
 * the RPN keypad.
 *
 * Everything that moves the machine or changes offsets is disabled while a
 * job runs or is paused, and while the machine is busy or in alarm; the
 * panel says why (see jogAvailability in jog.js).
 */

import { $, $$, el } from '../dom.js';
import {
    WORK_OFFSETS, MM_PER_INCH, displayUnits, unitsCommand, toDisplayUnits, formatPosition, jogAvailability, jogCommands,
    canCancelJog, setWorkPositionCommand, gotoCommands, isRotary, axisUnits, unitLabel
} from '../jog.js';
import { calculatorWith, currentValue, press } from '../rpn.js';
import { createContinuousJog, HOLD_DELAY_MS } from '../continuous-jog.js';
import { t } from '../i18n.js';

const AXES = ['X', 'Y', 'Z', 'A', 'B', 'C'];

/**
 * @brief Lists the axes the controller reports beyond X, Y and Z.
 * @param machine - the machine slice of the model
 * @return axis letters, e.g. ['A']
 */
export function reportedExtraAxes(machine) {
    return AXES.slice(3).filter((axis) => machine.mpos?.[axis.toLowerCase()] !== undefined);
}

/**
 * @brief Lists the axes to show: X, Y and Z always, plus reported axes that are not hidden.
 * @param machine - the machine slice of the model
 * @param hidden - axis letters hidden in Settings
 * @return axis letters, e.g. ['X', 'Y', 'Z', 'A']
 */
export function machineAxes(machine, hidden = []) {
    return ['X', 'Y', 'Z', ...reportedExtraAxes(machine).filter((axis) => !hidden.includes(axis))];
}

/**
 * @brief Picks the axis the right-hand jog column moves.
 * @param wanted - the axis chosen in the panel
 * @param axes - the axes shown
 * @return wanted if it is Z or a shown rotary axis, otherwise 'Z'
 */
export function columnAxis(wanted, axes) {
    return wanted !== 'Z' && axes.includes(wanted) && isRotary(wanted) ? wanted : 'Z';
}

/**
 * @brief Reads a jog button's move, e.g. 'X-,Y+' with step 1 gives { X: -1, Y: 1 }.
 * @param spec - the button's data-jog value
 * @param step - the step size in display units
 * @return distances per axis
 */
export function parseJog(spec, step) {
    const move = {};
    for (const part of String(spec).split(',')) {
        const match = /^([XYZABC])([+-])$/.exec(part.trim());
        if (match) {
            move[match[1]] = match[2] === '-' ? -step : step;
        }
    }
    return move;
}

/**
 * @brief Joins axis letters for a sentence: 'X', 'X and Y', 'X, Y and Z'.
 * @param axes - axis letters
 * @return the text
 */
function listAxes(axes) {
    return axes.length < 2 ? axes.join('') : t('{{first}} and {{last}}', { first: axes.slice(0, -1).join(', '), last: axes[axes.length - 1] });
}

/**
 * @brief Lists positions for a message, e.g. 'X 12.500, Y 4.250 mm, A 90.000°'.
 * @param axes - axis letters
 * @param positions - work positions in display units by axis letter
 * @param units - units of the linear axes, 'mm' or 'in'
 * @return the text
 */
function listPositions(axes, positions, units) {
    const linear = axes.filter((axis) => !isRotary(axis)).map((axis) => `${axis} ${formatPosition(positions[axis], units)}`);
    const rotary = axes.filter(isRotary).map((axis) => `${axis} ${formatPosition(positions[axis], 'deg')}°`);
    return [linear.length ? `${linear.join(', ')} ${units}` : '', ...rotary].filter(Boolean).join(', ');
}

/**
 * @brief Words the confirmation for a Zero button, with the values being replaced.
 * @param options.axes - the axes to zero
 * @param options.allAxes - every axis the machine has
 * @param options.positions - current work positions in display units by axis letter
 * @param options.units - 'mm' or 'in'
 * @param options.offset - where the change goes: the work offset, e.g. 'G54', or 'G92' on Marlin
 * @return { title, message, confirmLabel }
 */
export function zeroConfirmation({ axes, allAxes, positions, units, offset }) {
    const all = axes.length > 1 && axes.length === allAxes.length;
    const names = all ? t('all axes') : listAxes(axes);
    return {
        title: t('Zero {{names}}?', { names }),
        message: t('Sets the work position of {{names}} to 0 here ({{offset}}). Now: {{positions}}.', { names, offset, positions: listPositions(axes, positions, units) }),
        confirmLabel: all ? t('Zero all') : t('Zero {{axes}}', { axes: listAxes(axes) })
    };
}

/**
 * @brief Words the confirmation for X0 Y0.
 * @param options.positions - current work positions in display units by axis letter
 * @param options.units - 'mm' or 'in'
 * @param options.offset - the active work offset, e.g. 'G54'
 * @return { title, message, confirmLabel }
 */
export function gotoConfirmation({ positions, units, offset }) {
    return {
        title: t('Move to X0 Y0?'),
        message: t('Moves at rapid speed to X0 Y0 in {{offset}}, at the current Z height (Z {{z}} {{units}}). Now at {{positions}}.', { offset, z: formatPosition(positions.Z, units), units, positions: listPositions(['X', 'Y'], positions, units) }),
        confirmLabel: t('Move')
    };
}

/**
 * @brief Connects the jog panel to the model, connection and settings.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.settings - the settings store
 * @param options.confirm - the confirmation sheet from createConfirm()
 * @param options.root - the document
 */
export function mountJogPanel({ model, connection, settings, confirm, root = document }) {
    const wcsSeg = $('#wcs-seg', root);
    const dro = $('#dro', root);
    const homeButton = $('#home-button', root);
    const zeroXY = $('#zero-xy', root);
    const zeroAll = $('#zero-all', root);
    const gotoXY0 = $('#goto-xy0', root);
    const stepSeg = $('#step-seg', root);
    const unitsSeg = $('#units-seg', root);
    const cancelButton = $('#jog-cancel', root);
    const feedLabel = $('#jog-feed-label', root);
    const jogButtons = $$('[data-jog]', root);
    const columnButtons = $$('.jog-z [data-jog]', root);
    const columnRow = $('#jog-column-row', root);
    const columnSeg = $('#jog-column-seg', root);
    const rotaryStepSeg = $('#rotary-step-seg', root);
    const diagonalButtons = $$('.jog-btn.diagonal', root);

    const dialog = $('#set-dialog', root);
    const axisSeg = $('#set-axis-seg', root);
    const currentText = $('#set-current', root);
    const calcStack = $('#calc-stack', root);
    const calcEntry = $('#calc-entry', root);
    const setHereButton = $('#set-here', root);
    const goToButton = $('#go-to', root);

    let droAxes = '';
    let droCells = {};
    let dialogAxis = 'X';
    let calc = calculatorWith(0);

    /**
     * @brief Collects what the panel needs from the model and settings.
     * @return { machine, units, wcs, type, availability }
     */
    function current() {
        const { machine, connection: conn, workflow } = model.get();
        return {
            machine,
            units: displayUnits(machine.modal),
            wcs: machine.modal?.wcs || 'G54',
            type: conn.controllerType || machine.type,
            availability: jogAvailability({ workflow: workflow.state, activeState: machine.activeState, connected: conn.status === 'open' })
        };
    }

    /**
     * @brief Returns the current work position of an axis in display units.
     * @param axis - axis letter
     * @return the value
     */
    function workPosition(axis) {
        const { machine, units } = current();
        return toDisplayUnits(machine.wpos?.[axis.toLowerCase()] ?? 0, axisUnits(axis, units));
    }

    /**
     * @brief Lists the axes shown, leaving out those hidden in Settings.
     * @return axis letters
     */
    function shownAxes() {
        return machineAxes(current().machine, settings.get().hiddenAxes);
    }

    /**
     * @brief Returns the axis the right-hand jog column moves now.
     * @return 'Z', 'A', 'B' or 'C'
     */
    function currentColumnAxis() {
        return columnAxis(settings.get().jogColumnAxis, shownAxes());
    }

    /**
     * @brief Returns the selected step size for the current units.
     * @return the step in display units
     */
    function currentStep() {
        const s = settings.get();
        return current().units === 'in' ? s.imperialStep : s.metricStep;
    }

    /**
     * @brief Returns the work positions of all axes in display units.
     * @return values by axis letter
     */
    function workPositions() {
        return Object.fromEntries(shownAxes().map((axis) => [axis, workPosition(axis)]));
    }

    /**
     * @brief Zeroes axes, after asking when the setting says so.
     * @param axes - axis letters
     */
    async function zero(axes) {
        const { type, wcs, units, machine } = current();
        if (settings.get().confirmZero) {
            const question = zeroConfirmation({
                axes, allAxes: shownAxes(), positions: workPositions(), units, offset: type === 'Marlin' ? 'G92' : wcs
            });
            if (!(await confirm.ask(question))) {
                return;
            }
        }
        // Read the state again: the machine may have changed while the question was open.
        send('canSet', setWorkPositionCommand(current().type, current().wcs, Object.fromEntries(axes.map((axis) => [axis, 0]))));
    }

    /**
     * @brief Moves to X0 Y0, after asking when the setting says so.
     */
    async function gotoXY() {
        const { units, wcs } = current();
        if (settings.get().confirmZero && !(await confirm.ask(gotoConfirmation({ positions: workPositions(), units, offset: wcs })))) {
            return;
        }
        send('canSet', gotoCommands({ X: 0, Y: 0 }));
    }

    /**
     * @brief Sends G-code if the action is still allowed (the state may have changed since the button was drawn).
     * @param allowed - which permission the action needs: 'canJog', 'canSet' or 'canHome'
     * @param lines - one line or several
     */
    function send(allowed, lines) {
        if (current().availability[allowed]) {
            connection.gcode(lines);
        }
    }

    // ---------- Work offset ----------

    /**
     * @brief Rebuilds the work offset buttons; hidden for Marlin, which has none.
     */
    function renderWcs() {
        const { wcs, type, availability } = current();
        wcsSeg.parentElement.hidden = type === 'Marlin';
        wcsSeg.replaceChildren(...WORK_OFFSETS.map((name) => el('button', {
            type: 'button',
            'aria-pressed': name === wcs ? 'true' : 'false',
            disabled: !availability.canSet && name !== wcs,
            onclick: () => send('canSet', name)
        }, name)));
    }

    // ---------- Position readout ----------

    /**
     * @brief Tells app.css how tall one readout row is, so the digits can grow with the card.
     * (Container query height units do not work here: the card's height comes from flex layout.)
     */
    function measureDro() {
        const rows = Number(dro.style.getPropertyValue('--axes')) || 1;
        const height = dro.clientHeight;
        if (height > 0) {
            dro.style.setProperty('--dro-row', `${Math.floor(height / rows)}px`);
        }
    }
    if (typeof ResizeObserver === 'function') {
        new ResizeObserver(measureDro).observe(dro);
    }

    /**
     * @brief Builds the readout rows when the set of axes changes.
     * @param axes - axis letters to show
     */
    function buildDro(axes) {
        droCells = {};
        // app.css sizes the rows and digits from the number of axes.
        dro.style.setProperty('--axes', String(Math.max(axes.length, 1)));
        dro.dataset.axes = String(axes.length);
        measureDro();
        dro.replaceChildren(...axes.map((axis) => {
            const work = el('span', { class: 'mono dro-work' });
            const machinePos = el('span', { class: 'mono dro-machine' });
            const valueButton = el('button', {
                type: 'button',
                class: 'dro-value',
                'aria-label': t('Set or go to {{axis}}', { axis }),
                title: t('Set {{axis}} or move to a {{axis}} position', { axis }),
                onclick: () => openDialog(axis)
            }, work, machinePos);
            const zeroButton = el('button', {
                type: 'button',
                class: 'btn',
                title: t('Set the {{axis}} work position to 0 here', { axis }),
                onclick: () => zero([axis])
            }, t('Zero'));
            droCells[axis] = { work, machinePos, valueButton, zeroButton };
            return el('div', { class: 'dro-row' }, el('span', { class: 'dro-axis' }, axis), valueButton, zeroButton);
        }));
    }

    /**
     * @brief Updates the readout values.
     */
    function renderDro() {
        const { machine, units, availability } = current();
        const axes = shownAxes();
        if (axes.join() !== droAxes) {
            droAxes = axes.join();
            buildDro(axes);
            // The column switch and feed note list the shown axes too.
            renderSteps();
        }
        for (const axis of axes) {
            const key = axis.toLowerCase();
            const cells = droCells[axis];
            const u = axisUnits(axis, units);
            const degree = u === 'deg' ? '°' : '';
            cells.work.textContent = formatPosition(toDisplayUnits(machine.wpos?.[key] ?? 0, u), u) + degree;
            cells.machinePos.textContent = machine.hasWorkPosition
                ? `MPos ${formatPosition(toDisplayUnits(machine.mpos?.[key] ?? 0, u), u)}${degree}`
                : t('Position');
            cells.valueButton.disabled = !availability.canSet && !availability.canJog;
            cells.zeroButton.disabled = !availability.canSet;
        }
    }

    // ---------- Steps, buttons, lock ----------

    /**
     * @brief Rebuilds the step buttons for the current units.
     */
    function renderSteps() {
        const { units } = current();
        const s = settings.get();
        const steps = units === 'in' ? s.imperialSteps : s.metricSteps;
        const step = currentStep();
        stepSeg.replaceChildren(...steps.map((value) => el('button', {
            type: 'button',
            'aria-pressed': value === step ? 'true' : 'false',
            onclick: () => settings.update(units === 'in' ? { imperialStep: value } : { metricStep: value })
        }, String(value))));
        const feedUnits = units === 'in' ? 'in/min' : 'mm/min';
        const feed = (mm) => (units === 'in' ? Math.round((mm / MM_PER_INCH) * 10) / 10 : mm);
        const rotary = shownAxes().filter(isRotary);
        const feeds = `${feed(s.jogFeedXY)} ${feedUnits}, Z ${feed(s.jogFeedZ)} ${feedUnits}`
            + (rotary.length ? `, ${rotary.join(', ')} ${s.jogFeedRotary}°/min` : '');
        feedLabel.textContent = t('Tap a position to set it or go to it. Jog feed {{feeds}}.', { feeds })
            + (s.jogContinuous && current().type === 'Grbl' ? ` ${t('Hold an arrow to jog until you let go.')}` : '');
        for (const button of diagonalButtons) {
            button.classList.toggle('invisible', !s.jogDiagonals);
        }
        renderColumn();
    }

    /**
     * @brief Shows the Z / A / B / C switch for the right-hand jog column, and the
     * rotary step sizes when a rotary axis is chosen. Hidden when only Z is there.
     */
    function renderColumn() {
        const s = settings.get();
        const rotary = shownAxes().filter(isRotary);
        const axis = currentColumnAxis();
        columnRow.hidden = rotary.length === 0;
        columnSeg.replaceChildren(...['Z', ...rotary].map((value) => el('button', {
            type: 'button',
            title: t('The right-hand buttons jog {{value}}', { value }),
            'aria-pressed': value === axis ? 'true' : 'false',
            onclick: () => settings.update({ jogColumnAxis: value })
        }, value)));
        rotaryStepSeg.hidden = !isRotary(axis);
        rotaryStepSeg.replaceChildren(...s.rotarySteps.map((value) => el('button', {
            type: 'button',
            'aria-pressed': value === s.rotaryStep ? 'true' : 'false',
            title: t('Jog {{axis}} by {{value}}°', { axis, value }),
            onclick: () => settings.update({ rotaryStep: value })
        }, `${value}°`)));
        const [plus, minus] = columnButtons;
        plus.dataset.jog = `${axis}+`;
        plus.textContent = `${axis}+`;
        minus.dataset.jog = `${axis}-`;
        minus.textContent = `${axis}\u2212`;
    }

    /**
     * @brief Rebuilds the mm / in switch. Switching sends G21 or G20 to the controller,
     * so it is allowed only when offsets may be changed too (idle, no job).
     */
    function renderUnits() {
        const { units, availability } = current();
        unitsSeg.replaceChildren(...[['mm', t('millimeters (G21)')], ['in', t('inches (G20)')]].map(([value, title]) => el('button', {
            type: 'button',
            title: value === units ? t('The controller works in {{units}}', { units: title }) : t('Switch the controller to {{units}}', { units: title }),
            'aria-pressed': value === units ? 'true' : 'false',
            disabled: value !== units && !availability.canSet,
            onclick: () => {
                if (value !== current().units) {
                    send('canSet', unitsCommand(value));
                }
            }
        }, value)));
    }

    /**
     * @brief Enables or disables the controls and shows why they are locked.
     */
    function renderAvailability() {
        const { availability, type } = current();
        for (const button of jogButtons) {
            button.disabled = !availability.canJog;
        }
        cancelButton.classList.toggle('invisible', !canCancelJog(type));
        cancelButton.disabled = !availability.canJog;
        homeButton.disabled = !availability.canHome;
        zeroXY.disabled = !availability.canSet;
        zeroAll.disabled = !availability.canSet;
        gotoXY0.disabled = !availability.canSet;
        setHereButton.disabled = !availability.canSet;
        goToButton.disabled = !availability.canSet;
        renderUnits();
    }

    // ---------- Hold to jog (Grbl) ----------

    const holdJog = createContinuousJog({
        write: (line) => connection.writeln(line),
        cancel: () => connection.command('jogCancel'),
    });
    let holdTimer = null;
    let holdButton = null;
    let skipClick = false;   // the click after a hold must not add a step

    /**
     * @brief Tells whether a press may turn into a continuous jog now.
     */
    function canHold() {
        const { type, availability } = current();
        return settings.get().jogContinuous && type === 'Grbl' && availability.canJog;
    }

    /**
     * @brief Ends a press: forgets a pending hold, stops a continuous jog.
     */
    function endHold() {
        clearTimeout(holdTimer);
        holdTimer = null;
        holdButton?.classList.remove('holding');
        holdButton = null;
        holdJog.stop();
    }

    /**
     * @brief Starts jogging continuously in a button's direction.
     * @param button - the held jog button
     */
    function beginHold(button) {
        holdTimer = null;
        if (!canHold()) {
            return;
        }
        const s = settings.get();
        const direction = parseJog(button.dataset.jog, 1);
        const axes = Object.keys(direction);
        const rotaryOnly = axes.every(isRotary);
        const feedMm = axes.includes('Z') ? s.jogFeedZ : s.jogFeedXY;
        skipClick = true;
        holdButton = button;
        button.classList.add('holding');
        holdJog.start(direction, { feedMm, feedDeg: s.jogFeedRotary, rotaryOnly });
    }

    for (const button of jogButtons) {
        button.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || !canHold()) {
                return;
            }
            endHold();
            skipClick = false;
            button.setPointerCapture?.(event.pointerId);
            holdTimer = setTimeout(() => beginHold(button), HOLD_DELAY_MS);
        });
        for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            button.addEventListener(name, endHold);
        }
        // A long press must not open the browser's menu over the button.
        button.addEventListener('contextmenu', (event) => {
            if (settings.get().jogContinuous) {
                event.preventDefault();
            }
        });
    }

    // Stop when the page goes to the background or loses focus while held.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            endHold();
        }
    });
    window.addEventListener('blur', endHold);

    for (const button of jogButtons) {
        button.addEventListener('click', () => {
            if (skipClick) {
                skipClick = false;
                return;
            }
            const { type, units } = current();
            const s = settings.get();
            const rotary = isRotary(button.dataset.jog[0]);
            const move = parseJog(button.dataset.jog, rotary ? s.rotaryStep : currentStep());
            const feedMm = 'Z' in move ? s.jogFeedZ : s.jogFeedXY;
            send('canJog', jogCommands(type, move, { units, feedMm, feedDeg: s.jogFeedRotary }));
        });
    }

    cancelButton.addEventListener('click', () => {
        // Jogs waiting in the cncjs feeder would start after the cancel, so stop the feeder
        // first; the short wait lets that reach the server before the cancel byte.
        connection.command('feeder:stop');
        setTimeout(() => connection.command('jogCancel'), 50);
    });
    homeButton.addEventListener('click', () => {
        if (current().availability.canHome) {
            connection.command('homing');
        }
    });
    zeroXY.addEventListener('click', () => zero(['X', 'Y']));
    zeroAll.addEventListener('click', () => zero(shownAxes()));
    gotoXY0.addEventListener('click', gotoXY);

    // ---------- Set-position dialog ----------

    /**
     * @brief Opens the dialog for an axis, starting from its current work position.
     * @param axis - axis letter
     */
    function openDialog(axis) {
        dialogAxis = axis;
        const { units } = current();
        calc = calculatorWith(Number(workPosition(axis).toFixed(axisUnits(axis, units) === 'in' ? 4 : 3)));
        renderDialog();
        if (!dialog.open) {
            dialog.showModal();
        }
    }

    /**
     * @brief Shows the dialog axis's current position, e.g. 'Current A: 90.000° · G54'.
     */
    function renderCurrentText() {
        const u = axisUnits(dialogAxis, current().units);
        const value = formatPosition(workPosition(dialogAxis), u);
        currentText.textContent = t('Current {{axis}}: {{value}}', { axis: dialogAxis, value: u === 'deg' ? `${value}°` : `${value} ${unitLabel(u)}` }) + ` · ${current().wcs}`;
    }

    /**
     * @brief Updates the dialog: axis buttons, current position, calculator and action labels.
     */
    function renderDialog() {
        axisSeg.replaceChildren(...shownAxes().map((axis) => el('button', {
            type: 'button',
            'aria-pressed': axis === dialogAxis ? 'true' : 'false',
            onclick: () => openDialog(axis)
        }, axis)));
        renderCurrentText();
        // The line above shows the value below the one displayed: the top of the stack while typing,
        // otherwise the second value on the stack.
        const below = calc.entry !== '' ? calc.stack[calc.stack.length - 1] : calc.stack[calc.stack.length - 2];
        calcStack.textContent = below !== undefined ? `y  ${below}` : '';
        const value = currentValue(calc);
        calcEntry.textContent = calc.entry !== '' ? calc.entry : (Number.isFinite(value) ? String(value) : '0');
        setHereButton.textContent = t('Set {{axis}} here', { axis: dialogAxis });
        goToButton.textContent = t('Go to {{axis}}', { axis: dialogAxis });
        renderAvailability();
    }

    for (const key of $$('[data-key]', dialog)) {
        key.addEventListener('click', () => {
            calc = press(calc, key.dataset.key);
            renderDialog();
        });
    }

    /**
     * @brief Returns the calculator's value if it is a usable number.
     * @return the number, or null
     */
    function dialogValue() {
        const value = currentValue(calc);
        return Number.isFinite(value) ? value : null;
    }

    setHereButton.addEventListener('click', () => {
        const value = dialogValue();
        if (value !== null) {
            send('canSet', setWorkPositionCommand(current().type, current().wcs, { [dialogAxis]: value }));
            dialog.close();
        }
    });
    goToButton.addEventListener('click', () => {
        const value = dialogValue();
        if (value !== null) {
            send('canSet', gotoCommands({ [dialogAxis]: value }));
            dialog.close();
        }
    });

    // ---------- Wiring ----------

    model.subscribe(['machine'], () => {
        if (holdJog.active() && !current().availability.canJog) {
            // Alarm (a limit switch), or the machine left Jog/Idle: stop sending.
            endHold();
        }
        renderDro();
        renderWcs();
        renderAvailability();
        if (dialog.open) {
            renderCurrentText();
        }
    });
    model.subscribe(['workflow', 'connection'], () => {
        if (holdJog.active() && !current().availability.canJog) {
            endHold();
        }
        renderDro();
        renderWcs();
        renderAvailability();
    });
    settings.subscribe(() => {
        renderSteps();
        renderDro();
    });
    // Step sizes depend on the units, which come from the machine's modal state.
    let lastUnits = '';
    model.subscribe(['machine'], () => {
        const { units } = current();
        if (units !== lastUnits) {
            lastUnits = units;
            renderSteps();
        }
    });

    renderDro();
    renderWcs();
    renderSteps();
    renderAvailability();
}
