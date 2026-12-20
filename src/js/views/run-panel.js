/*
 * Run panel: the loaded program, its progress, Start / Pause / Resume /
 * Stop, why a job is paused, the feed / spindle / rapid overrides, and the
 * modal state line.
 */

import { $, $$, el } from '../dom.js';
import { formatSize } from '../files.js';
import { RAPID_LEVELS, jobControls, formatDuration, jobProgress, describeHold, modalLine } from '../run.js';

/**
 * @brief Formats a whole number with thousands separators.
 * @param value - the number
 * @return the text
 */
function count(value) {
    return Number(value || 0).toLocaleString();
}

/**
 * @brief Describes progress in one line, e.g. 'Line 1,734 of 4,812 · 12:04 · ≈ 21:30 left'.
 * @param sender - the sender slice of the model
 * @param workflow - 'idle', 'running' or 'paused'
 * @return the text
 */
export function progressText(sender, workflow) {
    const { line, total } = jobProgress(sender);
    if (workflow === 'idle') {
        if (sender.finishTime > 0 && sender.startTime > 0) {
            return `Finished in ${formatDuration(sender.finishTime - sender.startTime) || '0:00'}`;
        }
        return `${count(total)} lines · ready`;
    }
    const elapsed = formatDuration(sender.elapsedTime);
    const remaining = formatDuration(sender.remainingTime);
    return [`Line ${count(line)} of ${count(total)}`, elapsed, remaining ? `≈ ${remaining} left` : ''].filter(Boolean).join(' · ');
}

/**
 * @brief Connects the Run panel.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.confirm - the confirmation sheet, for resuming after a tool change or an error
 * @param options.root - the document
 */
export function mountRunPanel({ model, connection, confirm, root = document }) {
    const empty = $('#run-empty', root);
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
            title: reason.title.startsWith('Tool change') ? 'Resume after the tool change?' : 'Resume after the error?',
            message: [reason.message, reason.title.startsWith('Tool change')
                ? 'Check that the new tool is in and its length is set before the job goes on.'
                : 'Check what went wrong before the job goes on.'].filter(Boolean).join(' '),
            confirmLabel: 'Resume'
        }))) {
            return;
        }
        // The state may have changed while the question was open.
        if (current().canResume) {
            connection.command('gcode:resume');
        }
    });

    for (const row of $$('[data-override]', root)) {
        const command = row.dataset.override === 'feed' ? 'feedOverride' : 'spindleOverride';
        for (const button of $$('button[data-step]', row)) {
            button.addEventListener('click', () => connection.command(command, Number(button.dataset.step)));
        }
    }

    /**
     * @brief Shows the program, progress and job buttons.
     */
    function renderJob() {
        const { gcode, sender, workflow, connection: conn } = model.get();
        const controls = current();
        empty.hidden = gcode.loaded;
        job.hidden = !gcode.loaded;

        name.textContent = gcode.name;
        name.title = gcode.name;
        meta.textContent = [`${count(sender.total)} lines`, formatSize(sender.size ?? gcode.text.length)].filter(Boolean).join(' · ');
        unloadButton.disabled = !controls.canUnload;
        unloadButton.title = controls.canUnload ? 'Unload the program from cncjs' : 'Stop the job before unloading';

        const reason = workflow.state === 'paused' ? describeHold(sender.holdReason) : null;
        hold.hidden = !reason;
        if (reason) {
            holdTitle.textContent = reason.title;
            holdMessage.textContent = reason.message;
            holdMessage.hidden = !reason.message;
        }

        const progress = jobProgress(sender);
        const shownPercent = workflow.state === 'idle' && !(sender.finishTime > 0) ? 0 : progress.percent;
        progressLine.textContent = progressText(sender, workflow.state);
        percent.textContent = workflow.state === 'idle' && !(sender.finishTime > 0) ? '' : `${shownPercent}%`;
        bar.style.width = `${shownPercent}%`;
        progressRole.setAttribute('aria-valuenow', String(shownPercent));

        // One set of buttons at a time: Start, or Pause / Resume with Stop.
        const busy = workflow.state !== 'idle';
        startButton.hidden = busy;
        startButton.disabled = !controls.canStart;
        startButton.title = controls.canStart ? 'Start the job' : (conn.status !== 'open' ? 'Not connected' : 'The machine must be idle to start');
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
        for (const row of $$('[data-override]', root)) {
            const value = machine.overrides[row.dataset.override];
            const valueButton = $('.override-value', row);
            valueButton.textContent = `${value}%`;
            valueButton.classList.toggle('changed', value !== 100);
            for (const button of $$('button', row)) {
                button.disabled = !connected;
            }
        }
        for (const button of rapidSeg.children) {
            button.disabled = !connected;
            button.setAttribute('aria-pressed', machine.overrides.rapid === Number(button.dataset.level) ? 'true' : 'false');
        }
        modal.textContent = connected ? modalLine(machine) : '';
        renderJob();
    }

    // Built once; status reports only change their state, so a tap is never lost to a rebuild.
    rapidSeg.replaceChildren(...RAPID_LEVELS.map((level) => el('button', {
        type: 'button',
        'data-level': String(level),
        title: `Rapid moves at ${level}%`,
        onclick: () => connection.command('rapidOverride', level)
    }, `${level}%`)));

    model.subscribe(['gcode', 'sender', 'workflow', 'connection'], renderJob);
    model.subscribe(['machine', 'connection'], renderMachine);
    renderMachine();
}
