/*
 * Turns a probing plan (operations.js) into G-code for Grbl run by cncjs.
 *
 * Kept free of the DOM so it can be unit tested.
 *
 * Grbl 1.1 has no parameters or expressions of its own, so this relies on
 * the cncjs feeder, which evaluates two things before a line goes out:
 *   - `%global.name = expr` stores a value in the cncjs macro context;
 *   - `[expr]` inside a line is replaced by its value.
 * After G38.2 Grbl reports the contact as [PRB:x,y,z:1] in machine
 * coordinates (in inches when $13=1), before the ok for that line. cncjs
 * keeps it as params.PRB with the numbers as strings, hence the unary +.
 * The feeder sends the next line only after that ok.
 *
 * A probe that finds nothing raises ALARM:4 or ALARM:5, and Grbl then
 * refuses the rest of the sequence. But after an error:N the feeder still
 * sends the next line, so a G38.2 the controller rejects would leave the
 * previous contact in params.PRB, and the offset would be set from it.
 * Before each probe the sequence therefore marks the stored report as used
 * (`%params.PRB.result=0`, which changes cncjs's copy of the last report);
 * only a new report sets result back to 1. A stored contact without a new
 * report is NaN (written 0/0: cncjs expressions know no NaN), and Grbl
 * rejects the G10 or G53 line that would use it ("XNaN" is not a number).
 * The stored values are set to NaN at the start too, because cncjs keeps
 * the old value when an assignment fails, and the globals outlive a run. The cncjs server generator planned for later
 * should stop the sequence at the first error instead.
 *
 * The lines must therefore be sent with connection.gcode() (the feeder), not
 * written to the port directly. They work the same as a cncjs macro.
 *
 * Moves are written in millimeters (G21) with an explicit G90 or G91 on
 * every line; the units and distance mode in effect before are put back at
 * the end.
 */

import { wcsNumber } from './operations.js';

/** Prefix of the cncjs global variables the sequence uses. */
export const VARIABLE_PREFIX = 'probe_';

const fmt = (n) => (Math.round(n * 1000) / 1000).toString();

/**
 * @brief Makes a description safe for a G-code comment: plain ASCII only.
 * @param text - the description
 * @return the text with typographic minus signs as '-' and other non-ASCII dropped
 */
function asciiComment(text) {
    return String(text).replace(/\u2212/g, '-').replace(/[^\x20-\x7e]/g, '');
}

/**
 * @brief Turns a plan expression into a cncjs expression.
 * @param expr - a plan expression with $name references
 * @return the expression with $name replaced by the global variable
 */
export function cncjsExpression(expr) {
    return String(expr).replace(/\$([a-z][a-z0-9]*)/gi, `global.${VARIABLE_PREFIX}$1`);
}

/**
 * @brief Writes the G-code for a plan.
 * @param plan - a plan from buildPlan() without problems
 * @param options - { modal, reportInches, title }: modal is the machine
 *        slice's modal state (units, distance) to put back at the end;
 *        reportInches is true when Grbl's $13=1; title names the run in the
 *        first comment
 * @return the lines, ready for connection.gcode(); empty for an empty plan
 */
export function toGcode(plan, { modal = {}, reportInches = false, title = '' } = {}) {
    if (!plan?.steps?.length) {
        return [];
    }
    const toMm = reportInches ? '*25.4' : '';
    const lines = [`; ${asciiComment(title || `Probe: ${plan.operation}`)}`, 'G21'];
    for (const step of plan.steps) {
        if (step.kind === 'store') {
            lines.push(`%global.${VARIABLE_PREFIX}${step.name}=0/0`);
        }
    }
    for (const step of plan.steps) {
        lines.push(`; ${asciiComment(step.say)}`);
        switch (step.kind) {
        case 'probe':
            lines.push('%params.PRB.result=0');
            lines.push(`G91 G38.2 ${step.axis}${fmt(step.distance)} F${fmt(step.feed)}`);
            break;
        case 'move':
            lines.push(step.feed
                ? `G91 G1 ${step.axis}${fmt(step.distance)} F${fmt(step.feed)}`
                : `G91 G0 ${step.axis}${fmt(step.distance)}`);
            break;
        case 'store':
            lines.push(`%global.${VARIABLE_PREFIX}${step.name}=params.PRB.result==1?+params.PRB.${step.axis.toLowerCase()}${toMm}:0/0`);
            break;
        case 'goto':
            lines.push(`G90 G53 G0 ${step.axis}[${cncjsExpression(step.expr)}]`);
            break;
        case 'dwell':
            lines.push(`G4 P${fmt(step.seconds)}`);
            break;
        case 'origin': {
            const words = Object.entries(step.values)
                .map(([axis, expr]) => `${axis}[${cncjsExpression(expr)}]`)
                .join(' ');
            lines.push(`G10 L2 P${wcsNumber(step.wcs)} ${words}`);
            break;
        }
        default:
            throw new Error(`Unknown probe step: ${step.kind}`);
        }
    }
    lines.push(modal.distance === 'G91' ? 'G91' : 'G90');
    if (modal.units === 'G20') {
        lines.push('G20');
    }
    return lines;
}
