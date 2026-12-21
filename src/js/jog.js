/*
 * Rules and G-code for jogging, zeroing and setting positions.
 *
 * Kept free of the DOM so they can be unit tested. The jog panel turns user
 * actions into calls of these functions and sends the result with
 * connection.gcode() or connection.command().
 *
 * Units: Grbl and the others report positions in millimeters. The display
 * follows the controller's modal units (G20 inches, G21 millimeters), as in
 * cncjs, so values typed for Set and Go to are in the displayed units.
 * Rotary axes (A, B, C) are in degrees whatever G20/G21 says, and are never
 * converted.
 */

import { ACTIVE_STATE } from './controller-state.js';

export const MM_PER_INCH = 25.4;

/** Work coordinate systems and their P number for G10 L20. */
export const WORK_OFFSETS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'];

/** Axes whose positions are angles in degrees. */
export const ROTARY_AXES = Object.freeze(['A', 'B', 'C']);

/**
 * @brief Tells whether an axis is rotary.
 * @param axis - an axis letter
 * @return true for A, B and C
 */
export function isRotary(axis) {
    return ROTARY_AXES.includes(String(axis).toUpperCase());
}

/**
 * @brief Returns the units of one axis.
 * @param axis - an axis letter
 * @param units - the display units of the linear axes, 'mm' or 'in'
 * @return 'deg' for rotary axes, otherwise units
 */
export function axisUnits(axis, units) {
    return isRotary(axis) ? 'deg' : units;
}

/**
 * @brief Returns the text shown after a value: 'mm', 'in' or '°'.
 * @param units - 'mm', 'in' or 'deg'
 * @return the label
 */
export function unitLabel(units) {
    return units === 'deg' ? '°' : units;
}

/**
 * @brief Tells which units the controller works in.
 * @param modal - the modal state of the machine slice
 * @return 'in' for G20, otherwise 'mm'
 */
export function displayUnits(modal = {}) {
    return modal.units === 'G20' ? 'in' : 'mm';
}

/**
 * @brief Builds the G-code that switches the controller's units.
 *
 * This changes the controller's modal state, not only the display: later
 * MDI commands and programs without their own G20/G21 use the new units.
 *
 * @param units - 'mm' or 'in'
 * @return 'G21' or 'G20'
 */
export function unitsCommand(units) {
    return units === 'in' ? 'G20' : 'G21';
}

/**
 * @brief Converts a position in millimeters to the display units.
 * @param valueMm - the value in millimeters (degrees for rotary axes)
 * @param units - 'mm', 'in' or 'deg' (see axisUnits)
 * @return the value in the display units
 */
export function toDisplayUnits(valueMm, units) {
    return units === 'in' ? valueMm / MM_PER_INCH : valueMm;
}

/**
 * @brief Formats a position for the display: 3 decimals for mm and degrees, 4 for inches, a real minus sign.
 * @param value - the value in display units
 * @param units - 'mm', 'in' or 'deg'
 * @return the formatted text, e.g. '−12.500'
 */
export function formatPosition(value, units) {
    const digits = units === 'in' ? 4 : 3;
    const text = (Number.isFinite(value) ? value : 0).toFixed(digits);
    // Avoid "-0.000" for values that round to zero.
    if (Number(text) === 0) {
        return (0).toFixed(digits);
    }
    return text.replace('-', '\u2212');
}

/**
 * @brief Formats a number for G-code: no exponent, no trailing zeros, at most 4 decimals.
 * @param value - the number
 * @return the text, e.g. '12.7' or '-0.0254'
 */
export function gcodeNumber(value) {
    const rounded = Math.round(value * 10000) / 10000;
    return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * @brief Works out what can be done right now, and why not.
 *
 * Grbl accepts jog commands only when idle or already jogging; nothing that
 * moves the machine or changes offsets is allowed while a job runs or is
 * paused (commands sent during a pause would run in the middle of the
 * program when it resumes).
 *
 * @param state.workflow - 'idle', 'running' or 'paused'
 * @param state.activeState - the machine state, e.g. 'Idle', 'Run', 'Alarm'
 * @param state.connected - whether the port is open
 * The header explains the locks that need explaining (see describeNotice in
 * views/header.js); short ones such as a Go to move only grey out the buttons.
 *
 * @return { canJog, canSet, canHome }
 */
export function jogAvailability({ workflow, activeState, connected }) {
    if (!connected) {
        return { canJog: false, canSet: false, canHome: false };
    }
    if (workflow === 'running' || workflow === 'paused') {
        return { canJog: false, canSet: false, canHome: false };
    }
    switch (activeState) {
    case ACTIVE_STATE.ALARM:
        return { canJog: false, canSet: false, canHome: true };
    case ACTIVE_STATE.HOME:
    case ACTIVE_STATE.RUN:
    case ACTIVE_STATE.HOLD:
    case ACTIVE_STATE.DOOR:
    case ACTIVE_STATE.CHECK:
    case ACTIVE_STATE.SLEEP:
        return { canJog: false, canSet: false, canHome: false };
    case ACTIVE_STATE.JOG:
        return { canJog: true, canSet: false, canHome: false };
    default:
        // Idle, or a controller that reports no state (Marlin).
        return { canJog: true, canSet: true, canHome: true };
    }
}

/**
 * @brief Builds the G-code for one jog step.
 *
 * Grbl gets a $J= jog in millimeters: it uses the jog feed, does not change
 * the modal state, and can be cancelled. Other controllers get a relative
 * G1 move in their current units, followed by G90. Rotary distances are
 * degrees and are never converted; a move of rotary axes only uses the
 * rotary feed in degrees per minute.
 *
 * @param controllerType - 'Grbl', 'Smoothie', 'Marlin' or 'TinyG'
 * @param move - distances per axis in display units, e.g. { X: 1, Y: -1 }
 * @param options.units - display units of the linear axes, 'mm' or 'in'
 * @param options.feedMm - feed rate in mm/min
 * @param options.feedDeg - feed rate in degrees/min, for rotary-only moves
 * @return the lines to send
 */
export function jogCommands(controllerType, move, { units, feedMm, feedDeg = feedMm }) {
    const axes = Object.entries(move).filter(([, distance]) => distance);
    if (axes.length === 0) {
        return [];
    }
    const rotaryOnly = axes.every(([axis]) => isRotary(axis));
    if (controllerType === 'Grbl') {
        const factor = units === 'in' ? MM_PER_INCH : 1;
        const words = axes.map(([axis, distance]) => `${axis}${gcodeNumber(isRotary(axis) ? distance : distance * factor)}`).join(' ');
        return [`$J=G91 G21 ${words} F${gcodeNumber(rotaryOnly ? feedDeg : feedMm)}`];
    }
    const feed = rotaryOnly ? feedDeg : (units === 'in' ? feedMm / MM_PER_INCH : feedMm);
    const words = axes.map(([axis, distance]) => `${axis}${gcodeNumber(distance)}`).join(' ');
    return ['G91', `G1 ${words} F${gcodeNumber(feed)}`, 'G90'];
}

/**
 * @brief Tells whether the controller can cancel a jog in progress.
 * @param controllerType - the controller type
 * @return true for Grbl and TinyG
 */
export function canCancelJog(controllerType) {
    return controllerType === 'Grbl' || controllerType === 'TinyG';
}

/**
 * @brief Builds the G-code that sets the work position of axes.
 *
 * Grbl, Smoothie and TinyG change the offset of the active work coordinate
 * system with G10 L20; Marlin has none and uses G92, as cncjs does.
 *
 * @param controllerType - the controller type
 * @param wcs - the active work coordinate system, e.g. 'G54'
 * @param values - new work positions in display units, e.g. { X: 0, Y: 0 }
 * @return the line to send
 */
export function setWorkPositionCommand(controllerType, wcs, values) {
    const words = Object.entries(values).map(([axis, value]) => `${axis}${gcodeNumber(value)}`).join(' ');
    if (controllerType === 'Marlin') {
        return `G92 ${words}`;
    }
    const p = WORK_OFFSETS.indexOf(wcs) + 1 || 1;
    return `G10 L20 P${p} ${words}`;
}

/**
 * @brief Builds the G-code that moves to a work position at rapid speed.
 * @param values - target work positions in display units, e.g. { X: 0, Y: 0 }
 * @return the lines to send; G90 makes sure the move is absolute
 */
export function gotoCommands(values) {
    const words = Object.entries(values).map(([axis, value]) => `${axis}${gcodeNumber(value)}`).join(' ');
    return ['G90', `G0 ${words}`];
}

/**
 * @brief Reads a list of step sizes typed by the user.
 * @param text - e.g. '0.01, 0.1, 1, 10'
 * @return the positive numbers in ascending order without duplicates; [] when none are valid
 */
export function parseSteps(text) {
    const numbers = String(text || '')
        .split(/[\s,;]+/)
        .map((part) => Number(part))
        .filter((n) => Number.isFinite(n) && n > 0);
    return [...new Set(numbers)].sort((a, b) => a - b);
}
