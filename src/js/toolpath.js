/*
 * Reads a G-code program into line segments for the toolpath preview, without DOM.
 *
 * Covers what the preview needs, in the spirit of cncjs's gcode-toolpath and
 * Mitch Bradley's tablet toolpath code: G0/G1/G2/G3 (G38.x drawn as feed
 * moves), arcs by I/J/K or R in all three planes (helical arcs too), G17/G18/
 * G19, G20/G21, G90/G91, G92/G92.1. Coordinates are millimeters in the
 * program's own frame (the work coordinate system it runs in). Lines in
 * machine coordinates (G53) and returns to stored positions (G28, G30) do
 * not draw: where they go depends on the machine, not the program.
 *
 * Each segment keeps the number of the program line it came from, counted
 * the way cncjs counts sent lines (blank lines left out), so the preview
 * can show what is done while a job runs.
 */

const MM_PER_INCH = 25.4;
const ARC_STEP = Math.PI / 36; // 5° per segment

/**
 * @brief Removes comments: (...) and everything after ';'.
 * @param line - one line of G-code
 * @return the line without comments
 */
function stripComments(line) {
    return line.replace(/\([^)]*\)/g, '').replace(/;.*$/, '');
}

/**
 * @brief Splits a line into words, e.g. 'G1X10 Y-2.5' → [['G', 1], ['X', 10], ['Y', -2.5]].
 * @param line - one line of G-code, comments removed
 * @return [letter, number] pairs
 */
export function parseWords(line) {
    const words = [];
    const re = /([A-Za-z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g;
    let match;
    while ((match = re.exec(line)) !== null) {
        words.push([match[1].toUpperCase(), Number(match[2])]);
    }
    return words;
}

/**
 * @brief An empty bounding box.
 * @return { min: {x,y,z}, max: {x,y,z} } with infinite bounds
 */
function emptyBox() {
    return { min: { x: Infinity, y: Infinity, z: Infinity }, max: { x: -Infinity, y: -Infinity, z: -Infinity } };
}

/**
 * @brief Grows a box to hold a point.
 * @param box - the box
 * @param p - {x, y, z}
 */
function grow(box, p) {
    box.min.x = Math.min(box.min.x, p.x);
    box.min.y = Math.min(box.min.y, p.y);
    box.min.z = Math.min(box.min.z, p.z);
    box.max.x = Math.max(box.max.x, p.x);
    box.max.y = Math.max(box.max.y, p.y);
    box.max.z = Math.max(box.max.z, p.z);
}

/**
 * @brief Reads a program.
 * @param text - the G-code program
 * @return {
 *   count,                 number of segments
 *   coords: Float32Array,  x1 y1 z1 x2 y2 z2 per segment
 *   kinds: Uint8Array,     0 rapid, 1 feed
 *   lines: Uint32Array,    program line per segment (blank lines not counted)
 *   bounds,                box of all moves, or null when nothing moves
 *   cutBounds,             box of feed moves, or null
 *   totalLines             program lines (blank lines not counted)
 * }
 */
export function parseProgram(text) {
    const coords = [];
    const kinds = [];
    const lineOf = [];
    const bounds = emptyBox();
    const cutBounds = emptyBox();
    let moved = false;
    let cut = false;

    const state = {
        motion: 'G0', plane: 'G17', inches: false, relative: false,
        pos: { x: 0, y: 0, z: 0 }, // tool position in the work frame, mm
        shift: { x: 0, y: 0, z: 0 } // G92: work frame = programmed coordinate + shift
    };

    const add = (from, to, kind, line) => {
        coords.push(from.x, from.y, from.z, to.x, to.y, to.z);
        kinds.push(kind);
        lineOf.push(line);
        grow(bounds, from);
        grow(bounds, to);
        moved = true;
        if (kind === 1) {
            grow(cutBounds, from);
            grow(cutBounds, to);
            cut = true;
        }
    };

    const rawLines = String(text || '').split('\n');
    let lineNumber = 0;
    for (const raw of rawLines) {
        if (raw.trim().length === 0) {
            continue; // cncjs does not count blank lines
        }
        const line = lineNumber;
        lineNumber += 1;
        const words = parseWords(stripComments(raw));
        if (words.length === 0) {
            continue;
        }

        const value = {};
        let machineCoords = false;
        let skipMove = false;
        let setOffset = false;
        for (const [letter, number] of words) {
            if (letter === 'G') {
                const g = Math.round(number * 10) / 10;
                if (g === 0 || g === 1 || g === 2 || g === 3) state.motion = `G${g}`;
                else if (g >= 38.2 && g <= 38.5) state.motion = 'G1';
                else if (g === 80) state.motion = 'G80';
                else if (g === 17 || g === 18 || g === 19) state.plane = `G${g}`;
                else if (g === 20) state.inches = true;
                else if (g === 21) state.inches = false;
                else if (g === 90) state.relative = false;
                else if (g === 91) state.relative = true;
                else if (g === 53) machineCoords = true;
                else if (g === 28 || g === 30 || g === 10 || g === 4) skipMove = true;
                else if (g === 92) setOffset = true;
                else if (g === 92.1) state.shift = { x: 0, y: 0, z: 0 };
            } else if ('XYZIJKR'.includes(letter)) {
                value[letter] = number * (state.inches ? MM_PER_INCH : 1);
            }
        }

        const hasAxis = 'X' in value || 'Y' in value || 'Z' in value;
        if (setOffset) {
            // G92: the current position gets the given coordinates; later absolute
            // coordinates are shifted by the difference. The tool does not move.
            for (const axis of ['x', 'y', 'z']) {
                const given = value[axis.toUpperCase()];
                if (given !== undefined) {
                    state.shift[axis] = state.pos[axis] - given;
                }
            }
            continue;
        }
        if (!hasAxis || skipMove || state.motion === 'G80') {
            continue;
        }

        const target = { ...state.pos };
        for (const axis of ['x', 'y', 'z']) {
            const given = value[axis.toUpperCase()];
            if (given !== undefined) {
                target[axis] = state.relative ? state.pos[axis] + given : given + state.shift[axis];
            }
        }
        if (machineCoords) {
            // Where a G53 move ends in the program frame is unknown; leave the position alone.
            continue;
        }

        if (state.motion === 'G2' || state.motion === 'G3') {
            addArc(state, state.pos, target, value, line, add);
        } else {
            add({ ...state.pos }, target, state.motion === 'G0' ? 0 : 1, line);
        }
        state.pos = target;
    }

    return {
        count: kinds.length,
        coords: Float32Array.from(coords),
        kinds: Uint8Array.from(kinds),
        lines: Uint32Array.from(lineOf),
        bounds: moved ? bounds : null,
        cutBounds: cut ? cutBounds : null,
        totalLines: lineNumber
    };
}

/**
 * @brief Turns an arc into short segments.
 * @param state - parser state (motion, plane)
 * @param start - start point
 * @param end - end point
 * @param value - the line's words in mm (I, J, K, R)
 * @param line - program line number
 * @param add - (from, to, kind, line) adds a segment
 */
function addArc(state, start, end, value, line, add) {
    // Map the plane to (a, b) in-plane axes and c, the linear axis.
    const [a, b, c, ia, ib] = {
        G17: ['x', 'y', 'z', 'I', 'J'],
        G18: ['z', 'x', 'y', 'K', 'I'],
        G19: ['y', 'z', 'x', 'J', 'K']
    }[state.plane];
    const clockwise = state.motion === 'G2';
    let ca;
    let cb;
    if (value.R !== undefined) {
        // Radius form: the center lies on the perpendicular bisector; R < 0 means the long way round.
        const dx = end[a] - start[a];
        const dy = end[b] - start[b];
        const chord = Math.hypot(dx, dy);
        const r = Math.abs(value.R);
        if (chord === 0 || chord > 2 * r + 1e-6) {
            add({ ...start }, end, 1, line);
            return;
        }
        const h = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
        let side = clockwise ? -1 : 1;
        if (value.R < 0) side = -side;
        ca = start[a] + dx / 2 - side * h * (dy / chord);
        cb = start[b] + dy / 2 + side * h * (dx / chord);
    } else {
        ca = start[a] + (value[ia] ?? 0);
        cb = start[b] + (value[ib] ?? 0);
    }

    const radius = Math.hypot(start[a] - ca, start[b] - cb);
    const t1 = Math.atan2(start[b] - cb, start[a] - ca);
    let t2 = Math.atan2(end[b] - cb, end[a] - ca);
    if (clockwise) {
        if (t2 >= t1 - 1e-9) t2 -= Math.PI * 2;
    } else if (t2 <= t1 + 1e-9) {
        t2 += Math.PI * 2;
    }
    const sweep = t2 - t1;
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / ARC_STEP));
    let prev = { ...start };
    for (let i = 1; i <= n; i++) {
        const t = t1 + (sweep * i) / n;
        const next = i === n ? { ...end } : {
            [a]: ca + radius * Math.cos(t),
            [b]: cb + radius * Math.sin(t),
            [c]: start[c] + ((end[c] - start[c]) * i) / n
        };
        add(prev, next, 1, line);
        prev = next;
    }
}

/**
 * @brief Checks whether a program stays inside the machine's travel.
 *
 * Grbl 1.1 keeps machine coordinates between -max travel and 0 on every
 * axis after homing ($130–$132), whichever way it homes. The program's box
 * is moved into machine coordinates with the current work offset.
 *
 * @param bounds - the program's box in work coordinates (mm), or null
 * @param options.travel - { x, y, z } max travel in mm ($130, $131, $132)
 * @param options.workOffset - { x, y, z } machine position of the work origin (mpos - wpos)
 * @return { fits, over: [{ axis, side: '+' | '-', by }] } or null when it cannot be told
 */
export function checkFit(bounds, { travel, workOffset }) {
    if (!bounds || !travel || !workOffset) {
        return null;
    }
    const over = [];
    for (const axis of ['x', 'y', 'z']) {
        const max = travel[axis];
        if (!(max > 0) || !Number.isFinite(workOffset[axis])) {
            return null;
        }
        const low = bounds.min[axis] + workOffset[axis];
        const high = bounds.max[axis] + workOffset[axis];
        if (low < -max - 1e-3) {
            over.push({ axis: axis.toUpperCase(), side: '-', by: -max - low });
        }
        if (high > 1e-3) {
            over.push({ axis: axis.toUpperCase(), side: '+', by: high });
        }
    }
    return { fits: over.length === 0, over };
}

/**
 * @brief Reads the max travel from Grbl settings as cncjs reports them.
 * @param controllerSettings - the controller:settings payload ({ settings: { '$130': '300.000', ... } })
 * @return { x, y, z } in mm, or null when not known
 */
export function grblTravel(controllerSettings) {
    const s = controllerSettings?.settings;
    if (!s) {
        return null;
    }
    const travel = { x: Number(s.$130), y: Number(s.$131), z: Number(s.$132) };
    return Object.values(travel).every((v) => v > 0) ? travel : null;
}
