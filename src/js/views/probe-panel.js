/*
 * The Probe tab: choose a probe and an operation, see what will happen,
 * check that it is safe to start, run the sequence and show the result.
 *
 * The sequence is generated from the profile (probe/operations.js) and
 * written as G-code for Grbl (probe/grbl-dialect.js). It goes through the
 * cncjs feeder like a macro. While it runs, the panel reads Grbl's
 * [PRB:...] reports from the controller messages to follow the progress and
 * to work out the result; the offsets themselves are set by the sequence.
 */

import { $, el } from '../dom.js';
import { CORNERS, EDGES, OPERATION_LABELS, buildPlan, computeResults } from '../probe/operations.js';
import { restoreModalLine, toGcodeWithSteps } from '../probe/grbl-dialect.js';
import { ACTIVE_STATE } from '../controller-state.js';
import { STOP_HOLD_TIMEOUT, checkReadiness, contactInMm, countProbes, createRunTracker, isProbeInputActive, isSentLine, stopStep } from '../probe/run.js';
import { canDo } from '../probe/profiles.js';
import { normalizeJob } from '../probe/job.js';
import { displayUnit, fromDisplay, lengthNumber } from '../probe/units.js';
import { DIAGRAM_SIZE, probeDiagram } from '../probe/diagram.js';
import { WORK_OFFSETS } from '../jog.js';
import { t, mark } from '../i18n.js';


const BORE_AXES = [['X', 'X'], ['Y', 'Y'], ['XY', mark('X and Y')]];

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * @brief Makes an SVG element.
 * @param tag - the tag name
 * @param attrs - attributes
 * @param text - text content, for <text>
 * @return the element
 */
function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) {
        node.setAttribute(name, String(value));
    }
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
}

/**
 * @brief Draws the picture of a probing run.
 * @param diagram - from probeDiagram()
 * @param progress - { done, active }: touches finished, and the one going on (-1 for none)
 * @param description - what the picture shows, for screen readers
 * @return the <svg> element
 */
function drawDiagram(diagram, { done, active }, description) {
    const svg = svgEl('svg', {
        viewBox: `0 0 ${DIAGRAM_SIZE.width} ${DIAGRAM_SIZE.height}`, role: 'img', 'aria-label': description,
        class: `probe-svg view-${diagram.view}`,
    });
    const points = (list) => list.map(([x, y]) => `${x},${y}`).join(' ');
    for (const shape of diagram.shapes) {
        const cls = `pd-${shape.cls}`;
        switch (shape.kind) {
        case 'rect':
            svg.append(svgEl('rect', { class: cls, x: shape.x, y: shape.y, width: shape.w, height: shape.h, rx: 3 }));
            break;
        case 'circle':
            svg.append(svgEl('circle', { class: cls, cx: shape.cx, cy: shape.cy, r: shape.r }));
            break;
        case 'line':
            svg.append(svgEl('polyline', { class: cls, points: points(shape.points), fill: 'none' }));
            break;
        case 'arrow': {
            const state = shape.touch < done ? ' done' : shape.touch === active ? ' active' : '';
            const g = svgEl('g', { class: `${cls}${state}` });
            g.append(svgEl('line', { x1: shape.from[0], y1: shape.from[1], x2: shape.to[0], y2: shape.to[1] }));
            g.append(svgEl('polygon', { points: points(shape.head) }));
            svg.append(g);
            break;
        }
        case 'text':
            svg.append(svgEl('text', { class: cls, x: shape.x, y: shape.y, 'text-anchor': shape.anchor }, shape.text));
            break;
        default:
            break;
        }
    }
    return svg;
}

/**
 * @brief Connects the Probe tab.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.store - the probe store from createProbeStore()
 * @param options.profilesUi - Settings > Probes, from mountProbeProfiles(), to add or change a probe
 * @param options.confirm - the confirmation sheet from createConfirm()
 * @param options.router - the router, to read the probes again when the tab opens
 * @param options.settings - the settings store, to keep the choices on this device (probeJob)
 * @param options.root - the document
 */
export function mountProbePanel({ model, connection, store, profilesUi, confirm, router, settings, root = document }) {
    const light = $('#probe-light', root);
    const editButton = $('#probe-edit', root);
    const lightText = $('#probe-light-text', root);
    const empty = $('#probe-empty', root);
    const main = $('#probe-main', root);
    const profileSeg = $('#probe-profile-seg', root);
    const opSeg = $('#probe-op-seg', root);
    const paramsBox = $('#probe-params', root);
    const wcsSeg = $('#probe-wcs-seg', root);
    const originToggle = $('#probe-set-origin', root);
    const originHint = $('#probe-origin-hint', root);
    const stepsList = $('#probe-steps', root);
    const startHintLine = $('#probe-start-hint', root);
    const diagramBox = $('#probe-diagram', root);
    const gcodeBox = $('#probe-gcode', root);
    const checksBox = $('#probe-checks', root);
    const runButton = $('#probe-run', root);
    const stopButton = $('#probe-stop', root);
    const resultBox = $('#probe-result', root);
    const statusLine = $('#probe-status', root);
    const measuresList = $('#probe-measures', root);

    // The choices on this device, kept over a reload; the probes themselves
    // are on the server. Sizes in mm, shown and typed in the machine's units.
    const job = normalizeJob(settings?.get().probeJob);
    let savedJob = JSON.stringify(job);
    let tapSeen = false;   // probe input seen active since the last run (the connection test)
    let run = null;        // { plan, expected, contacts, lastMessageId, reportInches, modal, failed, stopNote, done }
    let stopTimer = null;  // polls Grbl's state while Stop waits for the hold

    /**
     * @brief Returns the chosen profile, falling back to the first one.
     * @return the profile, or null when there are none
     */
    function currentProfile() {
        const { profiles } = store.get();
        return profiles.find((p) => p.id === job.profileId) || profiles[0] || null;
    }

    /**
     * @brief Returns the work offset to use: the chosen one, else the active one.
     * @return 'G54' to 'G59'
     */
    function currentWcs() {
        return job.wcs || model.get().machine.modal.wcs || 'G54';
    }

    /**
     * @brief Returns the unit to show and type sizes in: the machine's modal
     *        units, or during a run the units from before it (the sequence
     *        switches to G21 while it runs).
     * @return 'mm' or 'in'
     */
    function currentUnit() {
        const units = run && !run.done ? run.modal.units : model.get().machine.modal.units;
        return displayUnit(units);
    }

    /**
     * @brief Shows a length from a result in the display unit.
     * @param mm - the length in mm, or NaN when not measured
     * @return e.g. '12.345 mm', '0.486 in', or '—'
     */
    function showLength(mm) {
        const unit = currentUnit();
        return Number.isFinite(mm) ? `${lengthNumber(mm, unit)} ${unit}` : '—';
    }

    /**
     * @brief Builds the parameters for the operation from the choices.
     * @return the params for buildPlan()
     */
    function currentParams() {
        return {
            wcs: currentWcs(),
            setOrigin: job.setOrigin[job.operation],
            edge: job.edge,
            corner: job.corner,
            inside: job.inside,
            offset: job.offset,
            axes: job.axes,
            diameter: job.diameter,
            pocketSize: job.pocketSize,
            toolDiameter: job.toolDiameter,
            units: currentUnit() === 'in' ? 'G20' : 'G21',
        };
    }

    /**
     * @brief Builds the plan for the current choices.
     * @return { profile, plan, lines }
     */
    function currentPlan() {
        const profile = currentProfile();
        const plan = buildPlan(job.operation, profile, currentParams());
        const settings = model.get().settings?.settings || {};
        const { lines, stepOf } = toGcodeWithSteps(plan, {
            modal: model.get().machine.modal,
            reportInches: settings.$13 === '1',
            // The G-code comment stays English: G-code comments are ASCII only.
            title: `Probe ${job.operation} with ${profile?.name || ''} (cncjs-shopfloor-tablet)`,
        });
        return { profile, plan, lines, stepOf };
    }

    /**
     * @brief Forgets the result of the last run, once any choice changes:
     *        it belonged to the probe and operation it was made with.
     */
    function clearResult() {
        if (run && run.done) {
            run = null;
            renderResult();
        }
    }

    /**
     * @brief Makes a segmented control.
     * @param items - [[value, label], ...]
     * @param selected - the selected value
     * @param onSelect - called with the value tapped
     * @return the buttons
     */
    function segButtons(items, selected, onSelect) {
        return items.map(([value, label]) => el('button', {
            type: 'button',
            'aria-pressed': value === selected ? 'true' : 'false',
            disabled: Boolean(run && !run.done),
            onclick: () => {
                clearResult();
                onSelect(value);
            },
        }, label));
    }

    /**
     * @brief Makes a labelled size field that updates a job value.
     *
     * The job keeps millimeters; the field shows and takes the machine's
     * units. Something that isn't a number is kept as NaN, so the plan
     * reports the problem.
     * @param key - the job key
     * @param label - the label text, without the unit
     * @return the field
     */
    function numberField(key, label) {
        const unit = currentUnit();
        const input = el('input', { class: 'field mono', inputmode: 'decimal', style: 'width: 110px; text-align: right' });
        input.value = Number.isFinite(job[key]) ? lengthNumber(job[key], unit) : '';
        input.addEventListener('input', () => {
            clearResult();
            const raw = input.value.trim().replace(',', '.');
            job[key] = raw === '' ? NaN : fromDisplay(Number(raw), unit);
            renderPlan();
        });
        return el('div', { class: 'setting-row' }, el('label', { class: 'setting-label' }, `${label} (${unit})`), input);
    }

    /**
     * @brief Shows the parameters of the chosen operation.
     * @param profile - the chosen profile
     */
    function renderParams(profile) {
        const rows = [];
        const setAndRender = (key) => (value) => {
            job[key] = value;
            render();
        };
        if (job.operation === 'edge') {
            rows.push(el('div', { class: 'setting-row' }, el('span', { class: 'setting-label' }, t('Edge')),
                el('div', { class: 'seg probe-wide-seg', role: 'group', 'aria-label': t('Edge') },
                    ...segButtons(Object.entries(EDGES).map(([key, e]) => [key, t(e.short)]), job.edge, setAndRender('edge')))));
        }
        if (job.operation === 'corner') {
            const order = ['back-left', 'back-right', 'front-left', 'front-right'];
            rows.push(el('div', { class: 'setting-row' }, el('span', { class: 'setting-label' }, t('Corner')),
                el('div', { class: 'probe-corners', role: 'group', 'aria-label': t('Corner') },
                    ...segButtons(order.map((key) => [key, t(CORNERS[key].label)]), job.corner, setAndRender('corner')))));
            rows.push(el('div', { class: 'setting-row' }, el('span', { class: 'setting-label' }, t('Probe from')),
                el('div', { class: 'seg probe-wide-seg', role: 'group', 'aria-label': t('Probe from') },
                    ...segButtons([[false, t('Outside the stock')], [true, t('Inside a pocket')]], job.inside, setAndRender('inside')))));
            rows.push(job.inside
                ? numberField('pocketSize', t('Pocket width, about'))
                : numberField('offset', t('Move along the side')));
        }
        if (job.operation === 'bore') {
            rows.push(el('div', { class: 'setting-row' }, el('span', { class: 'setting-label' }, t('Axes')),
                el('div', { class: 'seg probe-wide-seg', role: 'group', 'aria-label': t('Axes') },
                    ...segButtons(BORE_AXES.map(([value, label]) => [value, t(label)]), job.axes, setAndRender('axes')))));
            rows.push(numberField('diameter', t('Hole diameter, about')));
        }
        if (profile?.kind === 'plate' && job.operation === 'edge') {
            rows.push(numberField('toolDiameter', t('Tool diameter')));
        }
        paramsBox.replaceChildren(...rows);
    }

    /**
     * @brief Shows where to put the probe before starting, for the operation.
     * @return the text
     */
    function startHint() {
        switch (job.operation) {
        case 'z':
            return t('Start above the surface, within the search distance.');
        case 'edge':
            return t('Start beside {{edge}}, at probing depth, within the search distance.', { edge: t(EDGES[job.edge].the) });
        case 'corner':
            return job.inside
                ? t('Start inside the pocket near the corner, at probing depth.')
                : t('Start outside the corner, diagonally off it, at probing depth.');
        case 'bore':
            return t('Start inside the hole, at probing depth; anywhere inside works, near the middle is quickest.');
        default:
            return '';
        }
    }

    /**
     * @brief Draws the picture of the run, with the touches done so far.
     * @param profile - the chosen profile
     */
    function renderDiagram(profile) {
        const diagram = probeDiagram(job.operation, profile, currentParams());
        if (!diagram) {
            diagramBox.replaceChildren();
            return;
        }
        // Each touch is two probes: the fast one and the slow one that measures.
        const touches = run ? Math.floor(run.contacts.length / 2) : 0;
        const progress = !run ? { done: 0, active: -1 }
            : run.done && !run.failed ? { done: Infinity, active: -1 }
                : { done: touches, active: run.done ? -1 : touches };
        diagramBox.replaceChildren(drawDiagram(diagram, progress, `${OPERATION_LABELS[job.operation]}: ${startHint()}`));
    }

    /**
     * @brief Lists the steps; during and after a run, the ones the controller
     *        has finished are checked, and the one going on is marked.
     * @param plan - the plan shown
     * @param lines - its G-code
     * @param stepOf - for each line, the index of its step
     */
    function renderSteps(plan, lines, stepOf) {
        const source = run ? run : { plan, lines, stepOf };
        // A step is finished once its last line sent to the controller was answered with ok.
        const lastSent = new Map();
        source.lines.forEach((line, i) => {
            if (isSentLine(line) && source.stepOf[i] >= 0) {
                lastSent.set(source.stepOf[i], i);
            }
        });
        const acknowledged = run ? run.acknowledgedLines : 0;
        let activeMarked = false;
        stepsList.replaceChildren(...source.plan.steps.flatMap((step, index) => {
            if (!lastSent.has(index)) {
                return [];   // nothing sent for it (keeping a contact)
            }
            const done = Boolean(run) && lastSent.get(index) < acknowledged;
            let cls = done ? 'done' : '';
            if (!done && run && !run.done && !activeMarked) {
                cls = 'active';
                activeMarked = true;
            }
            return [el('li', { class: cls || null }, step.say)];
        }));
    }

    /**
     * @brief Saves the choices on this device when they changed.
     */
    function rememberJob() {
        const text = JSON.stringify(job);
        if (text !== savedJob) {
            savedJob = text;
            settings?.update({ probeJob: JSON.parse(text) });
        }
    }

    /**
     * @brief Shows the steps, the G-code and what stands in the way of starting.
     *        Also saves the choices, since every change of a choice ends here.
     */
    function renderPlan() {
        rememberJob();
        const { profile, plan, lines, stepOf } = currentPlan();
        startHintLine.textContent = startHint();
        renderDiagram(profile);
        renderSteps(plan, lines, stepOf);
        gcodeBox.textContent = lines.join('\n');
        const { connection: conn, workflow, machine } = model.get();
        const { blocking, notes } = checkReadiness({
            controllerType: conn.controllerType,
            connected: conn.status === 'open',
            workflow: workflow.state,
            activeState: machine.activeState,
            spindle: machine.modal.spindle,
            probeInput: isProbeInputActive(machine),
            profile,
            tapSeen,
            planProblems: plan.problems,
        });
        const running = Boolean(run && !run.done);
        checksBox.replaceChildren(
            ...(running ? [] : blocking.map((text) => el('p', { class: 'probe-check blocking' }, text))),
            ...notes.map((text) => el('p', { class: 'probe-check note' }, text)));
        runButton.disabled = running || blocking.length > 0 || lines.length === 0;
        runButton.hidden = running;
        stopButton.hidden = !running;
        const set = job.setOrigin[job.operation];
        originToggle.setAttribute('aria-checked', set ? 'true' : 'false');
        originToggle.disabled = running;
        const axes = job.operation === 'z' ? 'Z' : job.operation === 'edge' ? EDGES[job.edge].axis
            : job.operation === 'corner' || job.axes === 'XY' ? t('X and Y') : job.axes;
        originHint.textContent = set
            ? t('Sets {{wcs}} {{axes}} zero at the result.', { wcs: currentWcs(), axes })
            : (job.operation === 'bore' ? t('Only measures, and moves to the center.') : t('Only measures; the work offset stays.'));
    }

    /**
     * @brief Shows the whole tab.
     */
    function render() {
        const { profiles, loaded } = store.get();
        empty.hidden = !loaded || profiles.length > 0;
        editButton.hidden = profiles.length === 0;
        main.hidden = profiles.length === 0;
        const profile = currentProfile();
        if (!profile) {
            return;
        }
        job.profileId = profile.id;
        if (!canDo(profile, job.operation)) {
            job.operation = profile.operations[0] || 'z';
        }
        profileSeg.replaceChildren(...segButtons(profiles.map((p) => [p.id, p.name]), profile.id, (id) => {
            job.profileId = id;
            tapSeen = false;
            render();
        }));
        opSeg.replaceChildren(...segButtons(profile.operations.map((op) => [op, t(OPERATION_LABELS[op])]), job.operation, (op) => {
            job.operation = op;
            render();
        }));
        wcsSeg.replaceChildren(...segButtons(WORK_OFFSETS.map((w) => [w, w]), currentWcs(), (w) => {
            job.wcs = w;
            render();
        }));
        renderParams(profile);
        renderPlan();
    }

    /**
     * @brief Shows the probe input light, and notes a touch for the connection test.
     */
    function renderLight() {
        const active = isProbeInputActive(model.get().machine);
        light.classList.toggle('active', active);
        lightText.textContent = active ? t('Probe input on') : t('Probe input off');
        if (active && !(run && !run.done) && !tapSeen) {
            tapSeen = true;
        }
    }

    /**
     * @brief Shows the progress or the result of the run.
     */
    function renderResult() {
        if (!run) {
            resultBox.hidden = true;
            return;
        }
        resultBox.hidden = false;
        const touches = run.contacts.length;
        if (run.failed) {
            statusLine.textContent = run.stopNote
                ? t('Stopped: {{failed}}. {{stopNote}}', { failed: run.failed, stopNote: run.stopNote })
                : t('Stopped: {{failed}}. Nothing after the failed step was done; check the offsets before you continue.', { failed: run.failed });
        } else if (!run.done) {
            statusLine.textContent = t('Probing… touch {{min}} of {{expected}}.', { min: Math.min(touches + 1, run.expected), expected: run.expected });
        } else {
            statusLine.textContent = run.plan.steps.some((s) => s.kind === 'origin')
                ? t('Done. {{wcs}} was set from the result.', { wcs: run.plan.wcs })
                : t('Done.');
        }
        const results = computeResults(run.plan, run.contacts);
        // Never "Done" without a result: a value that wasn't measured means a contact was missed.
        if (run.done && !run.failed && results.measures.some(({ value }) => !Number.isFinite(value))) {
            run.failed = t('the probe found no contact');
            run.stopNote = missedContactNote();
            statusLine.textContent = t('Stopped: {{failed}}. {{stopNote}}', { failed: run.failed, stopNote: run.stopNote });
        }
        const rows = results.measures.flatMap(({ label, value }) => [el('dt', {}, label), el('dd', { class: 'mono' }, showLength(value))]);
        measuresList.replaceChildren(...rows);
    }

    /**
     * @brief Follows the controller messages while a run is going on.
     * @param messages - the model's message list
     */
    function followRun(messages) {
        if (!run || run.done) {
            return;
        }
        // Lines written by any device and the controller's replies, in order:
        // the tracker pairs them, so another device's error doesn't stop this run.
        for (const message of messages) {
            if (message.id <= run.lastMessageId) {
                continue;
            }
            run.lastMessageId = message.id;
            if (message.dir === 'out') {
                run.tracker.write(message.text);
            } else if (message.dir === 'in') {
                run.tracker.read(message.text);
            }
        }
        updateRun();
    }

    /** How long to wait for a late contact report once the machine is idle, ms. */
    const LATE_REPORT_GRACE = 1000;
    /** The steps ran, but a contact wasn't reported: what was set from it can't be trusted. */
    const missedContactNote = () => t('The steps ran without a reported contact; check the offsets before you continue.');

    /**
     * @brief Takes the tracker's state into the run and shows it.
     *
     * When every line is answered but a contact report is missing, the run
     * waits for the machine to stay idle for a moment, and fails if the
     * report still hasn't come. If the machine moves again in between (a
     * simulator may report Idle between moves), the wait starts over.
     */
    function updateRun() {
        if (!run || run.done) {
            return;
        }
        const state = run.tracker.state();
        run.contacts = state.contacts.map((report) => contactInMm(report, run.reportInches));
        run.acknowledgedLines = state.acknowledgedLines;
        run.failed = state.failed;
        const idle = model.get().machine.activeState === ACTIVE_STATE.IDLE;
        if (state.done) {
            run.done = true;
            tapSeen = false;
            clearTimeout(run.lateTimer);
        } else if (run.lateTimer && !idle) {
            // Moving again: the report may still come at the end of the move.
            clearTimeout(run.lateTimer);
            run.lateTimer = 0;
        } else if (state.allAnswered && state.missingContacts > 0 && !run.lateTimer && idle) {
            const waiting = run;
            run.lateTimer = setTimeout(() => {
                if (run !== waiting || run.done) {
                    return;
                }
                run.lateTimer = 0;
                // Still idle after the grace: the report isn't coming.
                if (model.get().machine.activeState === ACTIVE_STATE.IDLE) {
                    run.tracker.giveUpOnReports();
                    run.stopNote = missedContactNote();
                }
                updateRun();
            }, LATE_REPORT_GRACE);
        }
        renderResult();
        // When the run ends, everything that was locked during it comes back.
        if (run.done) {
            render();
        } else {
            renderPlan();
        }
    }

    runButton.addEventListener('click', async () => {
        const { profile, plan, lines, stepOf } = currentPlan();
        if (runButton.disabled || !lines.length) {
            return;
        }
        const origin = plan.steps.find((s) => s.kind === 'origin');
        const ok = await confirm.ask({
            title: t('{{operation}} with {{name}}?', { operation: t(OPERATION_LABELS[plan.operation]), name: profile.name }),
            message: [
                t('The machine moves on its own: {{count}} touches.', { count: countProbes(plan) }),
                origin
                    ? t('{{wcs}} {{axes}} zero will be set from the result.', { wcs: plan.wcs, axes: Object.keys(origin.values).join(' ') })
                    : t('The work offset stays as it is.'),
                t('Keep your hands clear; Stop or the header Reset stops it.'),
            ].join(' '),
            confirmLabel: t('Probe'),
        });
        if (!ok) {
            return;
        }
        const messages = model.get().messages;
        run = {
            plan,
            lines,
            stepOf,
            tracker: createRunTracker(lines),
            expected: countProbes(plan),
            contacts: [],
            acknowledgedLines: 0,
            lastMessageId: messages.length ? messages[messages.length - 1].id : 0,
            reportInches: model.get().settings?.settings?.$13 === '1',
            modal: { ...model.get().machine.modal },
            failed: '',
            stopNote: '',
            done: false,
        };
        connection.gcode(lines);
        renderResult();
        render();
    });

    /**
     * @brief Finishes Stop: waits until the hold is complete, then resets
     *        Grbl and puts back the modal state from before the run.
     *
     * The first 500 ms are skipped, so a status report from before the
     * feed hold can't pass for a machine at rest (cncjs polls every 250 ms).
     * A line already on its way when the feeder stopped may start after the
     * hold arrived; a machine seen running again gets another hold.
     * @param target - the run being stopped (its note is updated)
     * @param modal - the modal state to put back after the reset
     */
    function finishStop(target, modal) {
        clearInterval(stopTimer);
        const started = Date.now();
        stopTimer = setInterval(() => {
            const elapsed = Date.now() - started;
            if (elapsed < 500) {
                return;
            }
            const machine = model.get().machine;
            const step = stopStep(machine);
            if (step === 'wait' && elapsed < STOP_HOLD_TIMEOUT) {
                if (machine.activeState === 'Run') {
                    connection.command('feedhold');
                }
                return;
            }
            clearInterval(stopTimer);
            stopTimer = null;
            if (step === 'reset') {
                connection.command('reset');
                target.stopNote = t('Grbl was reset after the machine stopped, so nothing of the probing is left to resume. Check the offsets before you continue.');
                setTimeout(() => {
                    if (model.get().machine.activeState === 'Idle') {
                        connection.gcode([restoreModalLine(modal)]);
                    }
                }, 1000);
            } else if (step === 'wait') {
                target.stopNote = t('The machine is still holding. Reset in the header ends the hold; Resume would carry on with the probing.');
            } else {
                target.stopNote = '';
            }
            renderResult();
        }, 100);
    }

    stopButton.addEventListener('click', () => {
        // Hold the motion and drop what the feeder has not sent yet; once
        // the axes stand still, reset Grbl (see finishStop).
        connection.command('feedhold');
        connection.command('feeder:stop');
        const modal = run?.modal || { ...model.get().machine.modal };
        if (run) {
            run.failed = t('stopped by you');
            run.stopNote = t('Waiting for the machine to stop…');
            run.done = true;
            finishStop(run, modal);
        }
        renderResult();
        render();
    });

    originToggle.addEventListener('click', () => {
        clearResult();
        job.setOrigin[job.operation] = !job.setOrigin[job.operation];
        renderPlan();
    });
    $('#probe-add', root).addEventListener('click', () => profilesUi.add());
    editButton.addEventListener('click', () => {
        const profile = currentProfile();
        if (profile) {
            profilesUi.edit(profile.id);
        }
    });

    store.subscribe(render);
    let shownUnit = currentUnit();
    model.subscribe(['machine'], () => {
        renderLight();
        if (currentUnit() !== shownUnit) {
            // G20/G21 changed: the size fields and texts switch units.
            shownUnit = currentUnit();
            render();
            renderResult();
        } else if (!run || run.done) {
            renderPlan();
        }
        // A run waiting for a late contact report gives up once the machine is idle.
        if (run && !run.done && run.tracker.state().allAnswered) {
            updateRun();
        }
    });
    model.subscribe(['connection', 'workflow', 'settings'], () => render());
    model.subscribe(['messages'], followRun);
    router.subscribe(({ panels }) => {
        if (panels.includes('probe')) {
            store.load().catch(() => {});
        }
    });
    renderLight();
    render();
}
