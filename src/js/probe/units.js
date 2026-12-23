/*
 * Lengths and feeds for showing and typing probing values in the machine's
 * units.
 *
 * Profiles, plans and results are always in millimeters: the probing
 * sequence switches to G21 and back. Only what the operator sees and types
 * follows the machine's modal units (G20 inches, G21 millimeters), like the
 * positions on the Jog tab.
 *
 * Kept free of the DOM so it can be unit tested.
 */

export const MM_PER_INCH = 25.4;

/**
 * @brief Returns the display unit for the machine's modal units.
 * @param modalUnits - 'G20' or 'G21' (anything else counts as G21)
 * @return 'in' or 'mm'
 */
export function displayUnit(modalUnits) {
    return modalUnits === 'G20' ? 'in' : 'mm';
}

/**
 * @brief Converts millimeters to the display unit.
 * @param mm - a length (or a feed per minute) in millimeters
 * @param unit - 'mm' or 'in'
 * @return the value in the display unit, not rounded
 */
export function toDisplay(mm, unit) {
    return unit === 'in' ? mm / MM_PER_INCH : mm;
}

/**
 * @brief Converts a value typed in the display unit to millimeters.
 *
 * Rounded to 0.0001 mm, so a value shown in inches and saved unchanged
 * comes back as the millimeters it was (20 mm, not 19.99999999992).
 *
 * @param value - the typed value in the display unit
 * @param unit - 'mm' or 'in'
 * @return millimeters
 */
export function fromDisplay(value, unit) {
    const mm = unit === 'in' ? value * MM_PER_INCH : value;
    return Math.round(mm * 10000) / 10000;
}

/**
 * @brief Rounds a length for showing: 3 decimals in mm, 4 in inches.
 * @param mm - the length in millimeters
 * @param unit - 'mm' or 'in'
 * @return the rounded number as text, without the unit
 */
export function lengthNumber(mm, unit) {
    const places = unit === 'in' ? 4 : 3;
    const factor = 10 ** places;
    return (Math.round(toDisplay(mm, unit) * factor) / factor).toString();
}

/**
 * @brief Rounds a feed for showing: whole mm/min, or 0.1 in/min.
 * @param mmPerMin - the feed in mm/min
 * @param unit - 'mm' or 'in'
 * @return the rounded number as text, without the unit
 */
export function feedNumber(mmPerMin, unit) {
    const factor = unit === 'in' ? 10 : 1;
    return (Math.round(toDisplay(mmPerMin, unit) * factor) / factor).toString();
}

/**
 * @brief Makes the text helpers for one display unit.
 * @param unit - 'mm' or 'in'
 * @return { unit, feedUnit, len(mm), signedLen(mm), feed(mmPerMin) }; len and
 *         feed include the unit, e.g. '0.3937 in', '3.9 in/min'
 */
export function unitText(unit = 'mm') {
    const feedUnit = `${unit}/min`;
    const len = (mm) => `${lengthNumber(mm, unit)} ${unit}`;
    return {
        unit,
        feedUnit,
        len,
        signedLen: (mm) => (mm >= 0 ? '+' : '') + len(mm),
        feed: (mmPerMin) => `${feedNumber(mmPerMin, unit)} ${feedUnit}`,
    };
}
