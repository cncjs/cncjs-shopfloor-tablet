/*
 * Rules for running a job, without DOM.
 *
 * cncjs streams the loaded program itself: `gcode:start`, `gcode:pause`,
 * `gcode:resume` and `gcode:stop` drive its workflow ('idle', 'running',
 * 'paused'), and `sender:status` reports progress. Stop is sent with
 * { force: true } as in the cncjs Visualizer: the server holds the machine,
 * then resets it, so motion stops at once.
 */

import { ACTIVE_STATE } from './controller-state.js';

/** Overrides the controllers take: feed and spindle in steps of ±10 / ±1 (0 = 100%), rapid as a level. */
export const RAPID_LEVELS = Object.freeze([25, 50, 100]);

/** The slider range for feed and spindle (Grbl's limits) and its step. */
export const OVERRIDE_RANGE = Object.freeze({ min: 10, max: 200, step: 5 });

/**
 * @brief Works out the override commands that reach a target value.
 *
 * cncjs cannot set an override to a value, only step it (±10, ±1) or reset
 * it to 100% (0). Starting with a reset makes the result independent of the
 * last reported value, which may be stale.
 *
 * @param target - the wanted percentage
 * @return the values to send with feedOverride / spindleOverride, e.g. 135 → [0, 10, 10, 10, 1, 1, 1, 1, 1]
 */
export function overrideSteps(target) {
    const value = Math.round(Math.min(OVERRIDE_RANGE.max, Math.max(OVERRIDE_RANGE.min, Number(target) || 100)));
    const diff = value - 100;
    const sign = Math.sign(diff);
    const tens = Math.floor(Math.abs(diff) / 10);
    const ones = Math.abs(diff) % 10;
    return [0, ...Array(tens).fill(10 * sign), ...Array(ones).fill(sign)];
}

/**
 * @brief Tells which job buttons can be used now.
 * @param options.connected - whether the port is open
 * @param options.loaded - whether a program is loaded
 * @param options.workflow - 'idle', 'running' or 'paused'
 * @param options.activeState - the machine state; Start needs Idle (or no state, as on Marlin)
 * @return { canStart, canPause, canResume, canStop, canUnload }
 */
export function jobControls({ connected, loaded, workflow, activeState }) {
    if (!connected) {
        return { canStart: false, canPause: false, canResume: false, canStop: false, canUnload: false };
    }
    const idleMachine = activeState === ACTIVE_STATE.IDLE || activeState === ACTIVE_STATE.UNKNOWN;
    return {
        canStart: loaded && workflow === 'idle' && idleMachine,
        canPause: workflow === 'running',
        canResume: workflow === 'paused',
        canStop: workflow === 'running' || workflow === 'paused',
        canUnload: loaded && workflow === 'idle'
    };
}

/**
 * @brief Formats a duration: 0:42, 12:04, 1:02:09.
 * @param ms - milliseconds
 * @return the text, or '' for no time
 */
export function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) {
        return '';
    }
    const total = Math.round(ms / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = String(total % 60).padStart(2, '0');
    return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/**
 * @brief Works out the progress of the loaded program.
 *
 * `received` counts lines the controller has acknowledged, so it trails what
 * was sent by the controller's buffer and matches what has actually run.
 *
 * @param sender - the sender slice of the model
 * @return { line, total, percent } with percent 0–100 (whole numbers)
 */
export function jobProgress(sender) {
    const total = Math.max(0, Number(sender?.total) || 0);
    const line = Math.min(total, Math.max(0, Number(sender?.received) || 0));
    return { line, total, percent: total > 0 ? Math.floor((line / total) * 100) : 0 };
}

/**
 * @brief Explains why a job is paused, from the hold reason cncjs reports.
 * @param reason - the sender's holdReason, e.g. { data: 'M6', msg: 'T2 M6' } or { err: true, msg }
 * @return { title, message, needsConfirm }; needsConfirm asks before resuming (tool change, error)
 */
export function describeHold(reason) {
    if (!reason || typeof reason !== 'object') {
        return { title: 'Paused', message: '', needsConfirm: false };
    }
    const message = typeof reason.msg === 'string' ? reason.msg : '';
    if (reason.err) {
        return { title: 'Paused by an error', message, needsConfirm: true };
    }
    switch (reason.data) {
    case 'M0':
        return { title: 'Program pause (M0)', message, needsConfirm: false };
    case 'M1':
        return { title: 'Optional stop (M1)', message, needsConfirm: false };
    case 'M6':
        return { title: 'Tool change (M6)', message, needsConfirm: true };
    default:
        return { title: 'Paused', message, needsConfirm: false };
    }
}

/**
 * @brief Builds the modal state line, e.g. 'G54 G17 G21 G90 G94 · M3 S12000 · T1 F600'.
 * @param machine - the machine slice of the model (modal, tool, spindle, feedrate)
 * @return the text, or '' when nothing is known
 */
export function modalLine(machine) {
    const modal = machine?.modal || {};
    const groups = [modal.wcs, modal.plane, modal.units, modal.distance, modal.feedrate].filter(Boolean).join(' ');
    const spindleWord = [modal.spindle, machine?.spindle ? `S${machine.spindle}` : ''].filter(Boolean).join(' ');
    const coolant = modal.coolant && modal.coolant !== 'M9' ? [].concat(modal.coolant).join(' ') : '';
    const toolFeed = [machine?.tool !== '' && machine?.tool !== undefined ? `T${machine.tool}` : '', machine?.feedrate ? `F${machine.feedrate}` : ''].filter(Boolean).join(' ');
    return [groups, [spindleWord, coolant].filter(Boolean).join(' '), toolFeed].filter(Boolean).join(' · ');
}
