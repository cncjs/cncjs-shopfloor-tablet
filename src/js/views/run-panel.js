/*
 * Run panel: the loaded program, its progress, Start / Pause / Resume /
 * Stop, why a job is paused, the feed / spindle / rapid overrides, and the
 * modal state line.
 */

import { $, $$, el } from '../dom.js';
import { formatSize } from '../files.js';
import { createDragSlider } from './drag-slider.js';
import { createToolpathView } from './toolpath-view.js';
import { createGcodeListView } from './gcode-list-view.js';
import { createErrorTracker } from '../gcode-list.js';
import { parseProgram, checkFit, grblTravel } from '../toolpath.js';
import { displayUnits, MM_PER_INCH } from '../jog.js';
import { RAPID_LEVELS, OVERRIDE_RANGE, overrideSteps, jobControls, formatDuration, jobProgress, describeHold, modalLine, actualLine } from '../run.js';
import { currentLanguage, t } from '../i18n.js';

/**
 * @brief Formats a whole number with thousands separators.
 * @param value - the number
 * @return the text
 */
function count(value) {
    return Number(value || 0).toLocaleString(currentLanguage());
}

/**
 * @brief Describes progress in one line, e.g. 'Line 1,734 of 4,812 · 12:04 · ≈ 21:30 left'.
 * @param sender - the sender slice of the model
 * @param workflow - 'idle', 'running' or 'paused'
 * @param elapsed - the time since the job started, ms; defaults to cncjs's last report
 * @return the text
 */
export function progressText(sender, workflow, elapsed = sender.elapsedTime) {
    const { line, total } = jobProgress(sender);
    if (workflow === 'idle') {
        if (sender.finishTime > 0 && sender.startTime > 0) {
            return t('Finished in {{value}}', { value: formatDuration(sender.finishTime - sender.startTime) || '0:00' });
        }
        return t('{{lines}} lines · ready', { lines: count(total) });
    }
    const remaining = formatDuration(sender.remainingTime);
    return [t('Line {{line}} of {{total}}', { line: count(line), total: count(total) }), formatDuration(elapsed), remaining ? t('≈ {{time}} left', { time: remaining }) : ''].filter(Boolean).join(' · ');
}

/**
 * @brief Tells whether a job is running or paused.
 * @param state - the workflow state
 */
function busyJob(state) {
    return state === 'running' || state === 'paused';
}

/**
 * @brief Counts on from cncjs's last elapsed time with this device's clock.
 *
 * cncjs reports the elapsed time only when the controller answers a line,
 * so once a short program sits in Grbl's buffer it stops changing. The
 * server's clock may differ from this device's, so the count goes on from
 * the last report, not from the start time.
 *
 * @return { elapsed(sender, now): the elapsed time, ms }
 */
export function createElapsedClock() {
    let lastReport = null; // { value, at }
    return {
        elapsed(sender, now = Date.now()) {
            const value = Number(sender.elapsedTime) || 0;
            if (!lastReport || lastReport.value !== value || !(sender.startTime > 0)) {
                lastReport = { value, at: now };
            }
            return sender.startTime > 0 ? value + (now - lastReport.at) : value;
        },
    };
}

/**
 * @brief Describes the program's size and whether it fits, e.g.
 * '120.0 × 80.0 mm, Z −3.00 to 5.00 · fits the machine'.
 * @param parsed - the parseProgram() result
 * @param fit - the checkFit() result, or null when unknown
 * @param units - display units, 'mm' or 'in'
 * @return { text, fitText, fits } (fitText empty when unknown)
 */
export function describeProgramSize(parsed, fit, units) {
    const box = parsed?.cutBounds || parsed?.bounds;
    if (!box) {
        return { text: t('No moves'), fitText: '', fits: null };
    }
    const k = units === 'in' ? 1 / MM_PER_INCH : 1;
    const d = units === 'in' ? 3 : 1;
    const n = (v) => (v * k).toFixed(units === 'in' ? 3 : 2).replace('-', '\u2212');
    const text = t("{{width}} × {{depth}} {{units}}, Z {{low}} to {{high}}", { width: ((box.max.x - box.min.x) * k).toFixed(d), depth: ((box.max.y - box.min.y) * k).toFixed(d), units, low: n(box.min.z), high: n(box.max.z) });
    if (!fit) {
        return { text, fitText: '', fits: null };
    }
    if (fit.fits) {
        return { text, fitText: t('fits the machine'), fits: true };
    }
    const worst = fit.over.reduce((a, b) => (b.by > a.by ? b : a));
    const values = { axis: worst.axis, distance: `${(worst.by * k).toFixed(d)} ${units}`, limit: `${worst.side}${worst.axis}` };
    const fitText = fit.over.length > 1
        ? t('{{axis}} runs {{distance}} past the {{limit}} travel (and {{count}} more)', { ...values, count: fit.over.length - 1 })
        : t('{{axis}} runs {{distance}} past the {{limit}} travel', values);
    return { text, fitText, fits: false };
}

/**
 * @brief Connects the Run panel.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.confirm - the confirmation sheet, for resuming after a tool change or an error
 * @param options.settings - the settings store (toolpathView, runView)
 * @param options.root - the document
 * @return { getProgramBounds }
 */
export function mountRunPanel({ model, connection, confirm, settings, root = document }) {
    const empty = $('#run-empty', root);
    const head = $('#run-head', root);
    const toolpathCard = $('#run-toolpath', root);
    const viewSeg = $('#toolpath-view-seg', root);
    const stats = $('#run-stats', root);
    const toolpath = createToolpathView($('#toolpath-canvas', root), { win: root.defaultView });
    let parsedText = null;
    let parsed = null;
    // The card shows the toolpath or the G-code listing; errors found while
    // the toolpath is shown put a dot on the G-code button.
    const runViewSeg = $('#run-view-seg', root);
    const toolpathArea = $('#toolpath-area', root);
    const listBox = $('#gcode-box', root);
    const listView = createGcodeListView($('#gcode-list', root), $('#gcode-follow', root));
    const errorTracker = createErrorTracker();
    let lastMessageId = model.get().messages.at(-1)?.id ?? 0;
    let jobStart = model.get().sender.startTime ?? 0;
    const elapsedClock = createElapsedClock();
    let progressTimer = 0;
    let unseenError = false;
    const job = $('#run-job', root);
    const name = $('#run-name', root);
    const meta = $('#run-meta', root);
    const unloadButton = $('#run-unload', root);
    const hold = $('#run-hold', root);
    const holdTitle = $('#run-hold-title', root);
    const holdMessage = $('#run-hold-message', root);
    const progressLine = $('#run-progress-text', root);
    const percent = $('#run-percent', root);
    const bar = $('#run-bar', root);
    const progressRole = bar.parentElement;
    const startButton = $('#run-start', root);
    const pauseButton = $('#run-pause', root);
    const resumeButton = $('#run-resume', root);
    const stopButton = $('#run-stop', root);
    const rapidSeg = $('#run-rapid', root);
    const modal = $('#run-modal', root);
    const actual = $('#run-actual', root);

    /**
     * @brief Returns the state the buttons depend on.
     */
    function current() {
        const { connection: conn, gcode, workflow, machine } = model.get();
        return jobControls({ connected: conn.status === 'open', loaded: gcode.loaded, workflow: workflow.state, activeState: machine.activeState });
    }

    startButton.addEventListener('click', () => current().canStart && connection.command('gcode:start'));
    pauseButton.addEventListener('click', () => current().canPause && connection.command('gcode:pause'));
    stopButton.addEventListener('click', () => current().canStop && connection.command('gcode:stop', { force: true }));
    unloadButton.addEventListener('click', () => current().canUnload && connection.command('gcode:unload'));
    resumeButton.addEventListener('click', async () => {
        const reason = describeHold(model.get().sender.holdReason);
        if (reason.needsConfirm && !(await confirm.ask({
            title: reason.toolChange ? t('Resume after the tool change?') : t('Resume after the error?'),
            message: [reason.message, reason.toolChange
                ? t('Check that the new tool is in and its length is set before the job goes on.')
                : t('Check what went wrong before the job goes on.')].filter(Boolean).join(' '),
            confirmLabel: t('Resume')
        }))) {
            return;
        }
        // The state may have changed while the question was open.
        if (current().canResume) {
            connection.command('gcode:resume');
        }
    });

    // Feed and spindle sliders. A released slider shows its target until the
    // controller reports it (or two seconds pass), so it does not jump back.
    const overrides = {};
    for (const row of $$('[data-override]', root)) {
        const kind = row.dataset.override;
        const command = kind === 'feed' ? 'feedOverride' : 'spindleOverride';
        const valueButton = $('.override-value', row);
        const entry = { valueButton, pending: null };
        const send = (target) => {
            entry.pending = { value: target, until: Date.now() + 2000 };
            for (const step of overrideSteps(target)) {
                connection.command(command, step);
            }
            renderMachine();
        };
        entry.slider = createDragSlider({
            label: kind === 'feed' ? t('Feed override') : t('Spindle override'),
            ...OVERRIDE_RANGE,
            mark: 100,
            format: (v) => `${v}%`,
            onInput: (v) => {
                valueButton.textContent = `${v}%`;
                valueButton.classList.toggle('changed', v !== 100);
            },
            onCommit: send
        });
        $('.override-slider', row).replaceWith(entry.slider.element);
        valueButton.addEventListener('click', () => send(100));
        overrides[kind] = entry;
    }

    /**
     * @brief Shows the program, progress and job buttons.
     */
    function renderJob() {
        const { gcode, sender, workflow, connection: conn } = model.get();
        const controls = current();
        empty.hidden = gcode.loaded;
        job.hidden = !gcode.loaded;
        head.hidden = !gcode.loaded;
        // The preview stays without a program: the tool, origin and travel help when jogging by hand.
        toolpathCard.hidden = false;

        // Read the program once per load.
        const text = gcode.loaded ? gcode.text : null;
        if (text !== parsedText) {
            parsedText = text;
            parsed = text ? parseProgram(text) : null;
            toolpath.setProgram(parsed);
            renderToolpathInfo();
            errorTracker.reset();
            listView.setProgram(text);
            unseenError = false;
            renderView();
        }
        // A new run of the program starts with no errors marked.
        if ((sender.startTime ?? 0) !== jobStart) {
            jobStart = sender.startTime ?? 0;
            if (jobStart > 0) {
                errorTracker.reset();
                unseenError = false;
                renderView();
            }
        }
        listView.update(sender, errorTracker.errors);
        toolpath.setProgress(workflow.state === 'idle' && !(sender.finishTime > 0) ? 0 : sender.received);

        name.textContent = gcode.name;
        name.title = gcode.name;
        meta.textContent = [t('{{lines}} lines', { lines: count(sender.total) }), formatSize(sender.size ?? gcode.text.length)].filter(Boolean).join(' · ');
        unloadButton.disabled = !controls.canUnload;
        unloadButton.title = controls.canUnload ? t('Unload the program from cncjs') : t('Stop the job before unloading');

        const reason = workflow.state === 'paused' ? describeHold(sender.holdReason) : null;
        hold.hidden = !reason;
        if (reason) {
            holdTitle.textContent = reason.title;
            holdMessage.textContent = reason.message;
            holdMessage.hidden = !reason.message;
        }

        const progress = jobProgress(sender);
        const shownPercent = workflow.state === 'idle' && !(sender.finishTime > 0) ? 0 : progress.percent;
        progressLine.textContent = progressText(sender, workflow.state, elapsedClock.elapsed(sender));
        // The elapsed time goes on between reports: redraw it every second during a job.
        if (busyJob(workflow.state) && !progressTimer) {
            progressTimer = setInterval(() => {
                const current = model.get();
                if (!busyJob(current.workflow.state)) {
                    clearInterval(progressTimer);
                    progressTimer = 0;
                    return;
                }
                progressLine.textContent = progressText(current.sender, current.workflow.state, elapsedClock.elapsed(current.sender));
            }, 1000);
        }
        percent.textContent = workflow.state === 'idle' && !(sender.finishTime > 0) ? '' : `${shownPercent}%`;
        bar.style.width = `${shownPercent}%`;
        progressRole.setAttribute('aria-valuenow', String(shownPercent));

        // One set of buttons at a time: Start, or Pause / Resume with Stop.
        const busy = workflow.state !== 'idle';
        startButton.hidden = busy;
        startButton.disabled = !controls.canStart;
        startButton.title = controls.canStart ? t('Start the job') : (conn.status !== 'open' ? t('Not connected') : t('The machine must be idle to start'));
        pauseButton.hidden = workflow.state !== 'running';
        resumeButton.hidden = workflow.state !== 'paused';
        stopButton.hidden = !busy;
        stopButton.disabled = !controls.canStop;
    }

    /**
     * @brief Shows the override values and the modal state line.
     */
    function renderMachine() {
        const { machine, connection: conn } = model.get();
        const connected = conn.status === 'open';
        for (const [kind, entry] of Object.entries(overrides)) {
            const reported = machine.overrides[kind];
            if (entry.pending && (reported === entry.pending.value || Date.now() > entry.pending.until)) {
                entry.pending = null;
            }
            entry.slider.setDisabled(!connected);
            entry.valueButton.disabled = !connected;
            if (entry.slider.dragging()) {
                continue;
            }
            const value = entry.pending ? entry.pending.value : reported;
            entry.slider.setValue(value);
            entry.valueButton.textContent = `${value}%`;
            entry.valueButton.classList.toggle('changed', value !== 100);
        }
        for (const button of rapidSeg.children) {
            button.disabled = !connected;
            button.setAttribute('aria-pressed', machine.overrides.rapid === Number(button.dataset.level) ? 'true' : 'false');
        }
        modal.textContent = connected ? (modalLine(machine) || t('Waiting for the controller…')) : '';
        actual.textContent = connected && actualLine(machine) ? `now ${actualLine(machine)}` : '';
        const w = machine.wpos;
        toolpath.setTool(connected && w ? { x: Number(w.x) || 0, y: Number(w.y) || 0, z: Number(w.z) || 0 } : null);
        renderToolpathInfo();
        renderJob();
    }

    /**
     * @brief Shows the machine travel in the preview and the size and fit line.
     */
    function renderToolpathInfo() {
        const { machine, settings: controllerSettings, connection: conn } = model.get();
        const travel = conn.status === 'open' && conn.controllerType === 'Grbl' ? grblTravel(controllerSettings) : null;
        let workOffset = null;
        if (travel && machine.hasWorkPosition && machine.mpos && machine.wpos) {
            workOffset = {};
            for (const axis of ['x', 'y', 'z']) {
                workOffset[axis] = Number(machine.mpos[axis]) - Number(machine.wpos[axis]);
            }
        }
        toolpath.setTravel(travel && workOffset ? {
            min: { x: -travel.x - workOffset.x, y: -travel.y - workOffset.y },
            max: { x: -workOffset.x, y: -workOffset.y }
        } : null);
        if (!parsed) {
            stats.replaceChildren();
            return;
        }
        const fit = travel && workOffset ? checkFit(parsed.bounds, { travel, workOffset }) : null;
        const { text, fitText, fits } = describeProgramSize(parsed, fit, displayUnits(machine.modal));
        stats.replaceChildren(text, ...(fitText ? [' · ', el('span', { class: fits ? 'fits' : 'over' }, fitText)] : []));
        stats.title = fit === null ? t('Whether it fits is shown for Grbl, from $130–$132 and the work offset, assuming the machine has been homed.') : '';
    }

    /**
     * @brief Reads the controller's replies for errors on program lines.
     * @param messages - the console messages
     */
    function followMessages(messages) {
        for (const message of messages) {
            if (message.id <= lastMessageId) {
                continue;
            }
            lastMessageId = message.id;
            if (message.dir === 'in' && errorTracker.read(message.text)) {
                const index = [...errorTracker.errors.keys()].at(-1);
                listView.update(model.get().sender, errorTracker.errors);
                listView.showLine(index);
                if (settings.get().runView !== 'gcode') {
                    unseenError = true;
                    renderView();
                }
            }
        }
    }

    /**
     * @brief Shows the Toolpath / G-code switch and the Top / Angle switch.
     */
    function renderView() {
        // Without a program there is nothing to list: the toolpath shows the
        // travel and the tool, and the choice comes back with the next program.
        const loaded = model.get().gcode.loaded;
        const showList = loaded && settings.get().runView === 'gcode';
        if (showList) {
            unseenError = false;
        }
        runViewSeg.replaceChildren(...[['toolpath', t('Toolpath')], ['gcode', t('G-code')]].map(([value, label]) => el('button', {
            type: 'button',
            'aria-pressed': (value === 'gcode') === showList ? 'true' : 'false',
            disabled: value === 'gcode' && !loaded,
            title: value === 'gcode'
                ? (!loaded ? t('No program loaded') : unseenError ? t('The program listing; a line failed') : t('The program listing'))
                : t('The toolpath preview'),
            onclick: () => settings.update({ runView: value })
        }, label, ...(value === 'gcode' && unseenError ? [el('span', { class: 'error-dot', 'aria-label': t('a line failed') })] : []))));
        toolpathArea.hidden = showList;
        viewSeg.hidden = showList;
        listBox.hidden = !showList;
        listView.setShown(showList);

        const current = settings.get().toolpathView;
        toolpath.setView(current);
        viewSeg.replaceChildren(...[['top', t('Top')], ['angle', '3D']].map(([value, label]) => el('button', {
            type: 'button',
            'aria-pressed': current === value ? 'true' : 'false',
            title: value === 'top' ? t('View from the top') : t('View at an angle'),
            onclick: () => settings.update({ toolpathView: value })
        }, label)));
    }

    // Built once; status reports only change their state, so a tap is never lost to a rebuild.
    rapidSeg.replaceChildren(...RAPID_LEVELS.map((level) => el('button', {
        type: 'button',
        'data-level': String(level),
        title: t('Rapid moves at {{level}}%', { level }),
        onclick: () => connection.command('rapidOverride', level)
    }, `${level}%`)));

    model.subscribe(['gcode', 'sender', 'workflow', 'connection'], renderJob);
    model.subscribe(['settings'], renderToolpathInfo);
    model.subscribe(['messages'], followMessages);
    settings.subscribe(renderView);
    renderView();
    model.subscribe(['machine', 'connection'], renderMachine);
    renderMachine();

    return {
        /**
         * @brief Returns the loaded program's box in mm, for macro expressions ([xmin] ...).
         * @return { min, max } or null
         */
        getProgramBounds: () => parsed?.bounds ?? null
    };
}
