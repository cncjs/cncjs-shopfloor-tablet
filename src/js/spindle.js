/*
 * Spindle and coolant outside a job: what the machine reports, when the
 * buttons may be used, and the G-code they send.
 *
 * Nothing is sent while a job runs or is paused: cncjs queues a command
 * sent during a pause, and it would run in the middle of the program when
 * the job resumes (a spindle stop half-way through a cut). During a job the
 * program controls the spindle, and the feed hold / Stop buttons are the
 * way to stop it.
 *
 * Kept free of the DOM so it can be unit tested.
 */

import { ACTIVE_STATE } from './controller-state.js';
import { t } from './i18n.js';

/** Spindle speed the sheet starts with on a device that has none saved. */
export const DEFAULT_SPINDLE_SPEED = 10000;

/** Top of the speed slider when the controller does not report a maximum ($30 on Grbl). */
export const DEFAULT_SPINDLE_MAX = 24000;

/**
 * @brief Reads the spindle and coolant state from the modal state.
 * @param machine - the machine slice of the model
 * @return { on, direction ('cw', 'ccw' or ''), speed, flood, mist }
 */
export function spindleState(machine) {
    const modal = machine?.modal || {};
    const coolant = [].concat(modal.coolant || []);
    const direction = modal.spindle === 'M3' ? 'cw' : modal.spindle === 'M4' ? 'ccw' : '';
    return {
        on: direction !== '',
        direction,
        speed: Number(machine?.spindle) || 0,
        flood: coolant.includes('M8'),
        mist: coolant.includes('M7'),
    };
}

/**
 * @brief Tells whether the spindle and coolant buttons may be used now.
 * @param state.workflow - 'idle', 'running' or 'paused'
 * @param state.activeState - the machine state
 * @param state.connected - whether the port is open
 * @return { allowed, reason }: reason says why not, '' when allowed
 */
export function spindleAvailability({ workflow, activeState, connected }) {
    if (!connected) {
        return { allowed: false, reason: t('No machine connected.') };
    }
    if (workflow === 'running' || workflow === 'paused') {
        return { allowed: false, reason: t('A job is running or paused: the program controls the spindle and coolant. A command sent now would run in the middle of the program when it resumes.') };
    }
    switch (activeState) {
    case ACTIVE_STATE.ALARM:
        return { allowed: false, reason: t('The machine is in alarm. Home or unlock it first.') };
    case ACTIVE_STATE.IDLE:
    case ACTIVE_STATE.UNKNOWN:
    case undefined:
        // Idle, or a controller that reports no state (Marlin).
        return { allowed: true, reason: '' };
    default:
        return { allowed: false, reason: t('The machine is busy ({{activeState}}). Wait until it is idle.', { activeState }) };
    }
}

/**
 * @brief Checks a typed spindle speed.
 * @param text - what was typed
 * @param maxSpeed - the controller's maximum (Grbl $30), or 0 when unknown
 * @return { speed, problem }: speed is null when there is a problem
 */
export function readSpindleSpeed(text, maxSpeed = 0) {
    const value = Number(String(text).trim().replace(',', '.'));
    if (String(text).trim() === '' || !Number.isFinite(value) || value <= 0) {
        return { speed: null, problem: t('Enter a speed above 0.') };
    }
    if (maxSpeed > 0 && value > maxSpeed) {
        return { speed: null, problem: t('The machine\'s maximum is {{maxSpeed}} rpm ($30).', { maxSpeed }) };
    }
    return { speed: Math.round(value), problem: '' };
}

/**
 * @brief Tells which spindle and coolant buttons fit the machine's state.
 *
 * A button that would send what the machine is already doing is off:
 * Start only while the spindle is off, Stop only while it runs, Flood or
 * Mist only while that coolant is off, Off only while some coolant is on.
 * While the spindle runs, the speed slider changes the speed directly.
 *
 * @param state - from spindleState()
 * @param allowed - from spindleAvailability(): false turns everything off
 * @return { start, stop, liveSpeed, flood, mist, coolantOff } as booleans
 */
export function spindleControls(state, allowed) {
    return {
        start: allowed && !state.on,
        stop: allowed && state.on,
        liveSpeed: allowed && state.on,
        flood: allowed && !state.flood,
        mist: allowed && !state.mist,
        coolantOff: allowed && (state.flood || state.mist),
    };
}

/**
 * @brief Works out the speed slider's range.
 * @param maxSpeed - the controller's maximum (Grbl $30), or 0 when unknown
 * @param minSpeed - the controller's minimum (Grbl $31), or 0
 * @param speeds - other speeds the slider must reach (running, saved)
 * @return { min, max, step }: 100 rpm steps, or 10 for a small range
 */
export function spindleSliderRange(maxSpeed = 0, minSpeed = 0, speeds = []) {
    const known = maxSpeed > 0;
    const top = known ? maxSpeed : Math.max(DEFAULT_SPINDLE_MAX, ...speeds.filter((v) => Number.isFinite(v)));
    const step = top >= 5000 ? 100 : 10;
    const bottom = Math.max(step, Math.ceil((minSpeed > 0 ? minSpeed : 0) / step) * step);
    return { min: Math.min(bottom, top), max: top, step };
}

/**
 * @brief Builds the G-code that changes the speed of the running spindle.
 *
 * Keeps the direction it runs in: M3 for clockwise, M4 for counter-clockwise.
 *
 * @param state - from spindleState(); the spindle must be on
 * @param speed - the new speed, rpm
 * @return the lines to send, or [] when the spindle is off
 */
export function spindleSpeedCommands(state, speed) {
    if (!state.on) {
        return [];
    }
    return [`${state.direction === 'ccw' ? 'M4' : 'M3'} S${Math.round(speed)}`];
}

/**
 * @brief Builds the G-code for a spindle or coolant button.
 * @param action - 'start' (clockwise), 'stop', 'flood', 'mist' or 'coolantOff'
 * @param speed - the spindle speed for 'start', rpm
 * @return the lines to send
 */
export function spindleCommands(action, speed = 0) {
    switch (action) {
    case 'start':
        return [`M3 S${Math.round(speed)}`];
    case 'stop':
        return ['M5'];
    case 'flood':
        return ['M8'];
    case 'mist':
        return ['M7'];
    case 'coolantOff':
        return ['M9'];
    default:
        return [];
    }
}
