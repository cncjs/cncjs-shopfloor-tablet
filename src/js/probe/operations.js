/*
 * Probing operations: each one turns a profile and the job's parameters
 * into a plan, a list of steps as data. A dialect (grbl-dialect.js) turns
 * the plan into G-code for one kind of controller, and computeResults()
 * works out the same values from the contacts the controller reports, for
 * showing them.
 *
 * Kept free of the DOM so it can be unit tested.
 *
 * Coordinates: every contact is a machine position, as Grbl reports it in
 * [PRB:...]. The plan sets work offsets with G10 L2, which takes the origin
 * in machine coordinates, so nothing depends on where the tool happens to be
 * when the offset is set. All lengths are in millimeters; only the `say`
 * texts and measure labels follow params.units (G20 or G21), so the operator
 * reads them in the machine's units.
 *
 * Steps:
 *   { kind: 'probe', axis, distance, feed }  probe relative to here; contact stops it
 *   { kind: 'move', axis, distance, feed }   relative move; feed null for a rapid
 *   { kind: 'store', name, axis }            keep the last contact's position
 *   { kind: 'goto', axis, expr }             machine position from an expression
 *   { kind: 'dwell', seconds }               wait
 *   { kind: 'origin', wcs, values }          set the work offset origin, { X: expr, ... }
 * Each step also has `say`, a short description for the operator.
 *
 * Expressions use numbers, + - * / and parentheses, and $name for a stored
 * contact position, e.g. '($xm+$xp)/2'.
 *
 * The operations, the fast probe with an optional slow one, and the bore
 * method (probe one wall, cross to the other, go to the middle) follow the
 * Probe Wizard in Mitch Bradley's WebUI-tablet-extension; its G-code is for
 * FluidNC, so none of it is copied here.
 */

import { canDo, PROBE_KINDS, SLOW_SEARCH_MARGIN } from './profiles.js';
import { displayUnit, unitText } from './units.js';

/** Work coordinate systems and their P number for G10. */
const WCS_NUMBER = Object.freeze({ G54: 1, G55: 2, G56: 3, G57: 4, G58: 5, G59: 6 });

/** Edges of the stock and the direction the probe moves to reach each. */
export const EDGES = Object.freeze({
    left: { axis: 'X', dir: 1, label: 'Left edge (X min)' },
    right: { axis: 'X', dir: -1, label: 'Right edge (X max)' },
    front: { axis: 'Y', dir: 1, label: 'Front edge (Y min)' },
    back: { axis: 'Y', dir: -1, label: 'Back edge (Y max)' },
});

/**
 * Corners of the stock and the directions toward the stock from outside
 * the corner. From inside a pocket the probe moves the other way.
 */
export const CORNERS = Object.freeze({
    'front-left': { dirX: 1, dirY: 1, label: 'Front left' },
    'front-right': { dirX: -1, dirY: 1, label: 'Front right' },
    'back-left': { dirX: 1, dirY: -1, label: 'Back left' },
    'back-right': { dirX: -1, dirY: -1, label: 'Back right' },
});

/** What each operation is called. */
export const OPERATION_LABELS = Object.freeze({
    z: 'Z surface',
    edge: 'Edge',
    corner: 'Corner',
    bore: 'Bore center',
});

const fmt = (n) => (Math.round(n * 1000) / 1000).toString();

/**
 * @brief Returns the radius the contact point is off the touched face.
 *
 * A 3D probe or needle touches with its tip, a plate with the tool in the
 * spindle, whose diameter is part of the job.
 *
 * @param profile - a normalized profile
 * @param params - the job's parameters (toolDiameter for a plate)
 * @return the radius in mm
 */
export function contactRadius(profile, params = {}) {
    const diameter = profile.kind === 'plate' ? Number(params.toolDiameter) || 0 : profile.tipDiameter;
    return diameter / 2;
}

/**
 * @brief Adds the steps that probe one face in two passes: a fast one to
 *        find it, a back-off by the release distance, and a slow one that
 *        measures; then keeps the contact of the slow pass.
 *
 * The slow pass looks only a little further than the release distance, so a
 * missed contact fails quickly instead of driving on.
 * @param steps - the plan to add to
 * @param profile - a normalized profile
 * @param axis - 'X', 'Y' or 'Z'
 * @param dir - 1 or -1, the direction toward the face
 * @param search - how far to look for the face, mm
 * @param name - the name the contact position is stored under
 * @param t - the text helpers from unitText()
 */
function touch(steps, profile, axis, dir, search, name, t) {
    steps.push({
        kind: 'probe', axis, distance: dir * search, feed: profile.fastFeed,
        say: `Probe ${axis}${dir > 0 ? '+' : '−'} up to ${t.len(search)} at ${t.feed(profile.fastFeed)}`,
    });
    steps.push({
        kind: 'move', axis, distance: -dir * profile.release, feed: null,
        say: `Back off ${t.len(profile.release)}`,
    });
    pause(steps, profile);
    steps.push({
        kind: 'probe', axis, distance: dir * (profile.release + SLOW_SEARCH_MARGIN), feed: profile.slowFeed,
        say: `Probe again slowly at ${t.feed(profile.slowFeed)}`,
    });
    steps.push({ kind: 'store', name, axis, say: `Keep the ${axis} contact as ${name}` });
}

/**
 * @brief Returns how far to search for a wall at most this far away.
 *
 * The size of a hole or pocket is a rough guess, so a margin of a fifth of
 * it, at least 2 mm, is added. A guess too small fails with ALARM:5 (no
 * contact); one too large only gives the probe more room, as G38.2 stops at
 * the first contact.
 *
 * @param distance - the largest expected distance to the wall, mm
 * @return the search distance, mm
 */
export function searchWithMargin(distance) {
    return Math.round((distance + Math.max(2, distance * 0.2)) * 100) / 100;
}

/**
 * @brief Adds the profile's pause, which gives the probe time to settle and
 *        release before the next probe starts.
 *
 * Used before the slow pass, and before a probe that starts right after
 * backing off from another face (a bore's second wall, a pocket corner's
 * second wall): Grbl refuses to start a probe while the input is still
 * active (ALARM:4).
 *
 * @param steps - the plan to add to
 * @param profile - a normalized profile
 */
function pause(steps, profile) {
    if (profile.pause > 0) {
        steps.push({ kind: 'dwell', seconds: profile.pause, say: `Wait ${fmt(profile.pause)} s` });
    }
}

/**
 * @brief Adds a relative move.
 * @param steps - the plan to add to
 * @param axis - the axis letter
 * @param distance - signed distance in mm
 * @param feed - feed in mm/min, or null for a rapid
 * @param t - the text helpers from unitText()
 */
function move(steps, axis, distance, feed, t) {
    if (Math.abs(distance) < 0.0005) {
        return;
    }
    steps.push({
        kind: 'move', axis, distance, feed,
        say: `Move ${axis} ${t.signedLen(distance)}${feed ? ` at ${t.feed(feed)}` : ''}`,
    });
}

/**
 * @brief Adds the retract after a measurement: back away from the contact,
 *        to a machine position measured from the contact itself.
 *
 * Not a relative move: the axis stops a few microns past the contact (it
 * has to decelerate after the probe triggers), so a relative retract would
 * end that much short. Measured from the contact, the probe ends exactly
 * the retract distance away from the touched point.
 *
 * The rule for every plan: after a touch, a relative move on that axis is
 * only used to back off for another probe on the same axis (the release
 * before the slow pass, a bore's move before crossing the hole), where the
 * next contact is what counts. Any other move on that axis goes to a
 * position computed from the contact.
 *
 * @param steps - the plan to add to
 * @param axis - the axis letter
 * @param name - the stored contact
 * @param dir - 1 or -1, the direction the probe moved toward the face
 * @param distance - the retract, mm
 * @param t - the text helpers from unitText()
 */
function retractFrom(steps, axis, name, dir, distance, t) {
    if (!(distance > 0)) {
        return;
    }
    steps.push({
        kind: 'goto', axis, expr: `$${name}${dir > 0 ? '-' : '+'}${fmt(distance)}`,
        say: `Move ${axis} to ${t.len(distance)} from the touch`,
    });
}

/**
 * @brief Adds the step that sets the work offset origin.
 * @param steps - the plan to add to
 * @param wcs - 'G54' to 'G59'
 * @param values - { X: expr, Y: expr, Z: expr }, only the axes to set
 * @param words - what the origin is, for the description
 */
function setOrigin(steps, wcs, values, words) {
    steps.push({
        kind: 'origin', wcs, values,
        say: `Set ${wcs} ${Object.keys(values).map((axis) => `${axis}0`).join(' ')} at ${words}`,
    });
}

/**
 * The operations. Each has `validate(profile, params)` returning a list of
 * problems (empty when it can run) and `build(profile, params)` returning
 * { steps, measures }, where measures are values worth showing after the run:
 * [{ label, expr }]. `t` holds the text helpers for the display unit.
 */
const OPERATIONS = {
    z: {
        validate: () => [],
        build(profile, params, t) {
            const steps = [];
            touch(steps, profile, 'Z', -1, profile.search, 'zc', t);
            const thickness = profile.kind === 'plate' ? profile.thickness : 0;
            const surface = thickness ? `$zc-${fmt(thickness)}` : '$zc';
            if (params.setOrigin !== false) {
                setOrigin(steps, params.wcs, { Z: surface },
                    thickness ? `the surface, ${t.len(thickness)} below the contact` : 'the contact');
            }
            // Lift clear, so a plate can be taken away.
            retractFrom(steps, 'Z', 'zc', -1, profile.retract, t);
            return { steps, measures: [{ label: 'Surface Z (machine)', expr: surface }] };
        },
    },

    edge: {
        validate(profile, params) {
            return EDGES[params.edge] ? [] : ['Choose an edge.'];
        },
        build(profile, params, t) {
            const { axis, dir, label } = EDGES[params.edge];
            const steps = [];
            touch(steps, profile, axis, dir, profile.search, 'ec', t);
            const offset = contactRadius(profile, params) + (profile.kind === 'plate' ? profile.wall : 0);
            const face = offset ? `$ec${dir > 0 ? '+' : '-'}${fmt(offset)}` : '$ec';
            if (params.setOrigin !== false) {
                setOrigin(steps, params.wcs, { [axis]: face }, `the ${label.toLowerCase()}`);
            }
            retractFrom(steps, axis, 'ec', dir, profile.retract, t);
            return { steps, measures: [{ label: `${label} (machine ${axis})`, expr: face }] };
        },
    },

    corner: {
        validate(profile, params) {
            const problems = [];
            if (!CORNERS[params.corner]) {
                problems.push('Choose a corner.');
            }
            if (!params.inside && !(Number(params.offset) > 0)) {
                problems.push('Set how far to move along the stock before probing.');
            }
            if (params.inside && !(Number(params.pocketSize) > 0)) {
                problems.push('Set about how wide the pocket is.');
            }
            return problems;
        },
        build(profile, params, t) {
            const corner = CORNERS[params.corner];
            const sign = params.inside ? -1 : 1;
            const dirX = sign * corner.dirX;
            const dirY = sign * corner.dirY;
            const steps = [];
            // Away from a face before moving along it, so the probe doesn't drag;
            // measured from the contact, like every move after a touch that
            // isn't followed by another probe on that axis.
            const backOff = Math.max(profile.retract, profile.release);
            if (params.inside) {
                // Inside a pocket: both walls are straight ahead, each at most
                // the pocket's width away from anywhere inside it.
                const search = searchWithMargin(Number(params.pocketSize));
                touch(steps, profile, 'X', dirX, search, 'cx', t);
                retractFrom(steps, 'X', 'cx', dirX, backOff, t);
                pause(steps, profile);
                touch(steps, profile, 'Y', dirY, search, 'cy', t);
                retractFrom(steps, 'Y', 'cy', dirY, profile.retract, t);
            } else {
                // Outside, from beyond the corner: slide along the side of the
                // stock before probing each face, and back again, so the probe
                // passes the corner in clear air.
                const offset = Number(params.offset);
                move(steps, 'Y', dirY * offset, profile.moveFeed, t);
                touch(steps, profile, 'X', dirX, profile.search, 'cx', t);
                retractFrom(steps, 'X', 'cx', dirX, backOff, t);
                move(steps, 'Y', -dirY * offset, profile.moveFeed, t);
                move(steps, 'X', dirX * (backOff + offset), profile.moveFeed, t);
                touch(steps, profile, 'Y', dirY, profile.search, 'cy', t);
                retractFrom(steps, 'Y', 'cy', dirY, profile.retract, t);
            }
            const r = contactRadius(profile, params);
            const face = (name, dir) => (r ? `$${name}${dir > 0 ? '+' : '-'}${fmt(r)}` : `$${name}`);
            const x = face('cx', dirX);
            const y = face('cy', dirY);
            if (params.setOrigin !== false) {
                setOrigin(steps, params.wcs, { X: x, Y: y },
                    `the ${corner.label.toLowerCase()} corner${params.inside ? ' of the pocket' : ''}`);
            }
            return { steps, measures: [{ label: 'Corner X (machine)', expr: x }, { label: 'Corner Y (machine)', expr: y }] };
        },
    },

    bore: {
        validate(profile, params) {
            const problems = ['X', 'Y', 'XY'].includes(params.axes) ? [] : ['Choose X, Y or both.'];
            if (!(Number(params.diameter) > 0)) {
                problems.push('Set about how large the hole is.');
            }
            return problems;
        },
        build(profile, params, t) {
            const steps = [];
            const measures = [];
            const center = {};
            const tip = 2 * contactRadius(profile, params);
            const diameter = Number(params.diameter);
            for (const axis of params.axes.split('')) {
                const a = axis.toLowerCase();
                // The first wall: from anywhere inside, at most the radius
                // away. Then across the hole to the other one, at most the
                // diameter from the first contact. The middle of any chord is
                // the center in that axis, so starting off center is fine.
                touch(steps, profile, axis, -1, searchWithMargin(diameter / 2), `${a}m`, t);
                move(steps, axis, profile.release, null, t);
                pause(steps, profile);
                touch(steps, profile, axis, 1, searchWithMargin(diameter), `${a}p`, t);
                center[axis] = `($${a}m+$${a}p)/2`;
                steps.push({ kind: 'goto', axis, expr: center[axis], say: `Move to the middle in ${axis}` });
                const measured = `$${a}p-$${a}m${tip ? `+${fmt(tip)}` : ''}`;
                measures.push({ label: `Center ${axis} (machine)`, expr: center[axis] });
                measures.push({ label: `Diameter in ${axis}`, expr: measured });
                measures.push({ label: `Off the expected ${t.len(diameter)}, in ${axis}`, expr: `${measured}-${fmt(diameter)}` });
            }
            if (params.setOrigin) {
                setOrigin(steps, params.wcs, center, 'the center');
            }
            return { steps, measures };
        },
    },
};

/**
 * @brief Checks whether an operation can run with a profile and parameters.
 * @param operation - a name from OPERATIONS in profiles.js
 * @param profile - a normalized profile
 * @param params - the job's parameters
 * @return a list of problems for the operator; empty when it can run
 */
export function validate(operation, profile, params = {}) {
    const op = OPERATIONS[operation];
    if (!op) {
        return ['Choose an operation.'];
    }
    if (!profile) {
        return ['Choose a probe.'];
    }
    if (!canDo(profile, operation)) {
        return [`${profile.name} (${PROBE_KINDS[profile.kind].toLowerCase()}) is not set up for ${OPERATION_LABELS[operation].toLowerCase()}.`];
    }
    const problems = [];
    if (!WCS_NUMBER[params.wcs]) {
        problems.push('Choose a work offset (G54 to G59).');
    }
    if (!(profile.release > 0)) {
        problems.push('The probe needs a release distance above 0, to back off between the two passes.');
    }
    return problems.concat(op.validate(profile, params));
}

/**
 * @brief Builds the plan for an operation.
 * @param operation - a name from OPERATIONS in profiles.js
 * @param profile - a normalized profile
 * @param params - the job's parameters: wcs, setOrigin, and per operation
 *        edge, corner + inside + offset or pocketSize, axes + diameter (bore),
 *        toolDiameter (plate), all in mm; units ('G20' or 'G21') for the texts
 * @return { operation, wcs, steps, measures, problems }; steps is empty when
 *         there are problems
 */
export function buildPlan(operation, profile, params = {}) {
    const problems = validate(operation, profile, params);
    if (problems.length) {
        return { operation, wcs: params.wcs, steps: [], measures: [], problems };
    }
    const t = unitText(displayUnit(params.units));
    const { steps, measures } = OPERATIONS[operation].build(profile, params, t);
    return { operation, wcs: params.wcs, steps, measures, problems };
}

/**
 * @brief Returns the P number G10 uses for a work offset.
 * @param wcs - 'G54' to 'G59'
 * @return 1 to 6
 */
export function wcsNumber(wcs) {
    return WCS_NUMBER[wcs];
}

/**
 * @brief Evaluates a plan expression.
 * @param expr - numbers, + - * / and parentheses, $name references
 * @param values - the stored positions by name
 * @return the value, or NaN when a name is missing or the expression is bad
 */
export function evaluate(expr, values = {}) {
    const tokens = String(expr).match(/\$[a-z][a-z0-9]*|\d+(?:\.\d+)?|\.\d+|[-+*/()]|\S/gi) || [];
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const primary = () => {
        const token = next();
        if (token === '(') {
            const value = sum();
            return next() === ')' ? value : NaN;
        }
        if (token === '-') {
            return -primary();
        }
        if (token === '+') {
            return primary();
        }
        if (token?.[0] === '$') {
            const value = values[token.slice(1)];
            return typeof value === 'number' ? value : NaN;
        }
        return /^(\d|\.)/.test(token ?? '') ? Number(token) : NaN;
    };
    const product = () => {
        let value = primary();
        while (peek() === '*' || peek() === '/') {
            value = next() === '*' ? value * primary() : value / primary();
        }
        return value;
    };
    const sum = () => {
        let value = product();
        while (peek() === '+' || peek() === '-') {
            value = next() === '+' ? value + product() : value - product();
        }
        return value;
    };
    const value = sum();
    return pos === tokens.length ? value : NaN;
}

/**
 * @brief Works out the values of a plan from the contacts of a run.
 * @param plan - a plan from buildPlan()
 * @param contacts - machine positions in mm, { x, y, z }, one per probe step
 *        in the order of the plan, as far as the run got
 * @return { values, measures: [{ label, value }], origin: { axis: value } };
 *         values not reached are NaN
 */
export function computeResults(plan, contacts = []) {
    const values = {};
    let probes = 0;
    for (const step of plan.steps) {
        if (step.kind === 'probe') {
            probes += 1;
        } else if (step.kind === 'store') {
            const contact = contacts[probes - 1];
            const value = Number(contact?.[step.axis.toLowerCase()]);
            if (contact && Number.isFinite(value)) {
                values[step.name] = value;
            }
        }
    }
    const origin = {};
    for (const step of plan.steps) {
        if (step.kind === 'origin') {
            for (const [axis, expr] of Object.entries(step.values)) {
                origin[axis] = evaluate(expr, values);
            }
        }
    }
    const measures = plan.measures.map(({ label, expr }) => ({ label, value: evaluate(expr, values) }));
    return { values, measures, origin };
}
