/*
 * The picture of a probing run on the Probe tab: the stock, the face or
 * corner being probed, where to put the probe, the moves and touches in
 * order, and where the origin goes.
 *
 * Kept free of the DOM so it can be unit tested: probeDiagram() returns
 * shapes in a 240 × 180 box, and the panel draws them as SVG. Edges,
 * corners and bores are seen from above, with the back of the machine at the
 * top (+Y up) and +X to the right; a Z surface is seen from the front.
 *
 * Shapes:
 *   { kind: 'rect', cls, x, y, w, h }
 *   { kind: 'circle', cls, cx, cy, r }
 *   { kind: 'line', cls, points: [[x, y], ...] }      a path through the points
 *   { kind: 'arrow', cls, from: [x, y], to: [x, y], head: [[x, y] × 3], touch }
 *        a touch toward a face; touch counts them from 0 in the order they run
 *   { kind: 'text', cls, x, y, text, anchor }
 * cls names the role: stock, pocket, hole, face, plate, tool, probe, move,
 * touch, origin, label.
 */

import { EDGES } from './operations.js';
import { displayUnit, unitText } from './units.js';
import { t } from '../i18n.js';

export const DIAGRAM_SIZE = Object.freeze({ width: 240, height: 180 });

// The stock seen from above, and its middle, around which views are mirrored.
const STOCK = { x: 50, y: 40, w: 140, h: 100 };
const MID_X = STOCK.x + STOCK.w / 2;
const MID_Y = STOCK.y + STOCK.h / 2;

/**
 * @brief Makes an arrow with its head.
 * @param from - [x, y] where it starts
 * @param to - [x, y] where it points
 * @param touch - the touch's number, from 0
 * @return the arrow shape
 */
function arrow(from, to, touch) {
    const [x1, y1] = from;
    const [x2, y2] = to;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const size = 6;
    const head = [
        [x2, y2],
        [x2 - ux * size - uy * size * 0.6, y2 - uy * size + ux * size * 0.6],
        [x2 - ux * size + uy * size * 0.6, y2 - uy * size - ux * size * 0.6],
    ].map(([x, y]) => [round(x), round(y)]);
    return { kind: 'arrow', cls: 'touch', from, to, head, touch };
}

const round = (n) => Math.round(n * 10) / 10;

/**
 * @brief Mirrors shapes drawn for the front-left case to another side.
 * @param shapes - the shapes
 * @param flipX - mirror left and right
 * @param flipY - mirror front and back
 * @return the mirrored shapes
 */
function mirror(shapes, flipX, flipY) {
    const mx = (x) => (flipX ? 2 * MID_X - x : x);
    const my = (y) => (flipY ? 2 * MID_Y - y : y);
    const point = ([x, y]) => [mx(x), my(y)];
    return shapes.map((s) => {
        switch (s.kind) {
        case 'rect':
            return { ...s, x: flipX ? 2 * MID_X - s.x - s.w : s.x, y: flipY ? 2 * MID_Y - s.y - s.h : s.y };
        case 'circle':
            return { ...s, cx: mx(s.cx), cy: my(s.cy) };
        case 'line':
            return { ...s, points: s.points.map(point) };
        case 'arrow':
            return { ...s, from: point(s.from), to: point(s.to), head: s.head.map(point) };
        case 'text':
            return {
                ...s, x: mx(s.x), y: flipY ? 2 * MID_Y - s.y + 8 : s.y,
                anchor: flipX && s.anchor === 'start' ? 'end' : flipX && s.anchor === 'end' ? 'start' : s.anchor,
            };
        default:
            return s;
        }
    });
}

const stock = () => ({ kind: 'rect', cls: 'stock', x: STOCK.x, y: STOCK.y, w: STOCK.w, h: STOCK.h });
const probeAt = (cx, cy) => ({ kind: 'circle', cls: 'probe', cx, cy, r: 6 });
const text = (x, y, value, cls = 'label', anchor = 'middle') => ({ kind: 'text', cls, x, y, text: value, anchor });

/**
 * @brief Draws a Z surface, seen from the front.
 * @param profile - the probe
 * @param setOrigin - whether Z0 is set
 * @param u - the text helpers from unitText()
 * @return the shapes
 */
function zSurface(profile, setOrigin, u) {
    const surface = 120;
    const shapes = [{ kind: 'rect', cls: 'stock', x: 30, y: surface, w: 180, h: 44 }, text(120, 152, t('Stock'))];
    let touchY = surface;
    if (profile.kind === 'plate') {
        shapes.push({ kind: 'rect', cls: 'plate', x: 96, y: surface - 14, w: 48, h: 14 });
        shapes.push(text(150, surface - 3, t('plate {{thickness}}', { thickness: u.len(profile.thickness) }), 'label', 'start'));
        touchY = surface - 14;
    }
    // The tool or probe above, with its tip.
    shapes.push({ kind: 'rect', cls: 'tool', x: 113, y: 8, w: 14, h: 44 });
    if (profile.kind === 'plate') {
        shapes.push({ kind: 'line', cls: 'tool', points: [[113, 52], [120, 62], [127, 52]] });
    } else {
        shapes.push({ kind: 'line', cls: 'tool', points: [[120, 52], [120, 62]] });
        shapes.push({ kind: 'circle', cls: 'probe', cx: 120, cy: 66, r: 4 });
    }
    shapes.push(arrow([138, 60], [138, touchY - 2], 0));
    if (setOrigin) {
        shapes.push({ kind: 'line', cls: 'origin', points: [[22, surface], [218, surface]] });
        shapes.push(text(26, surface - 5, 'Z0', 'origin', 'start'));
    }
    return shapes;
}

/**
 * @brief Draws an edge, seen from above.
 * @param profile - the probe
 * @param edge - a key of EDGES
 * @param setOrigin - whether the origin is set on that edge
 * @return the shapes
 */
function edgeView(profile, edge, setOrigin) {
    const { axis } = EDGES[edge];
    // Drawn for the left edge, then turned to the chosen one.
    const shapes = [stock(), text(MID_X, MID_Y + 4, t('Stock'))];
    let touchX = STOCK.x;
    if (profile.kind === 'plate') {
        shapes.push({ kind: 'rect', cls: 'plate', x: STOCK.x - 10, y: MID_Y - 18, w: 10, h: 36 });
        touchX = STOCK.x - 10;
    }
    shapes.push({ kind: 'line', cls: 'face', points: [[STOCK.x, STOCK.y], [STOCK.x, STOCK.y + STOCK.h]] });
    shapes.push(probeAt(touchX - 22, MID_Y));
    shapes.push(arrow([touchX - 14, MID_Y], [touchX - 3, MID_Y], 0));
    if (setOrigin) {
        shapes.push(text(STOCK.x + 4, STOCK.y - 6, `${axis}0`, 'origin', 'start'));
    }
    if (edge === 'left') {
        return shapes;
    }
    if (edge === 'right') {
        return mirror(shapes, true, false);
    }
    // Front and back: the left-edge drawing turned a quarter, onto the
    // stock's front or back face.
    const turn = (x, y) => {
        // Distance in front of the left face becomes distance below the front face.
        const outside = STOCK.x - x;
        const along = y - MID_Y;
        return [MID_X + along, STOCK.y + STOCK.h + outside];
    };
    const turned = shapes.map((s) => {
        switch (s.kind) {
        case 'rect':
            if (s.cls === 'stock') {
                return s;
            }
            return { ...s, x: MID_X + (s.y - MID_Y), y: STOCK.y + STOCK.h + (STOCK.x - s.x - s.w), w: s.h, h: s.w };
        case 'circle':
            return { ...s, ...Object.fromEntries([['cx', turn(s.cx, s.cy)[0]], ['cy', turn(s.cx, s.cy)[1]]]) };
        case 'line':
            return s.cls === 'face'
                ? { ...s, points: [[STOCK.x, STOCK.y + STOCK.h], [STOCK.x + STOCK.w, STOCK.y + STOCK.h]] }
                : { ...s, points: s.points.map(([x, y]) => turn(x, y)) };
        case 'arrow':
            return arrow(turn(...s.from), turn(...s.to), s.touch);
        case 'text':
            return s.cls === 'origin' ? text(STOCK.x + STOCK.w + 4, STOCK.y + STOCK.h - 4, `${axis}0`, 'origin', 'start') : s;
        default:
            return s;
        }
    });
    return edge === 'front' ? turned : mirror(turned, false, true);
}

/**
 * @brief Draws a corner, seen from above.
 * @param corner - 'front-left', 'front-right', 'back-left' or 'back-right'
 * @param inside - true for a pocket's corner
 * @param pocketSize - the pocket's width, about, mm (inside only)
 * @param setOrigin - whether the origin is set at the corner
 * @param u - the text helpers from unitText()
 * @return the shapes
 */
function cornerView(corner, inside, setOrigin, pocketSize, u) {
    const flipX = corner.endsWith('right');
    const flipY = corner.startsWith('back');
    let shapes;
    if (inside) {
        const pocket = { x: 72, y: 56, w: 96, h: 68 };
        const cx = pocket.x;
        const cy = pocket.y + pocket.h;
        shapes = [
            stock(),
            { kind: 'rect', cls: 'pocket', ...pocket },
            text(MID_X, STOCK.y + 12, t('Stock')),
            text(MID_X, pocket.y + 22, pocketSize > 0 ? t('Pocket ~{{size}}', { size: u.len(pocketSize) }) : t('Pocket')),
            { kind: 'line', cls: 'face', points: [[cx, cy - 36], [cx, cy], [cx + 36, cy]] },
            probeAt(cx + 26, cy - 26),
            arrow([cx + 18, cy - 26], [cx + 3, cy - 26], 0),
            arrow([cx + 26, cy - 18], [cx + 26, cy - 3], 1),
        ];
        if (setOrigin) {
            shapes.push(text(cx + 40, cy + 12, 'X0 Y0', 'origin', 'start'));
        }
    } else {
        const cx = STOCK.x;
        const cy = STOCK.y + STOCK.h;
        const start = [cx - 22, cy + 22];
        shapes = [
            stock(),
            text(MID_X, MID_Y + 4, t('Stock')),
            { kind: 'line', cls: 'face', points: [[cx, cy - 40], [cx, cy], [cx + 40, cy]] },
            // Slide along the left side, touch it, come back, go along the front, touch it.
            { kind: 'line', cls: 'move', points: [start, [start[0], cy - 20]] },
            arrow([start[0], cy - 20], [cx - 2, cy - 20], 0),
            { kind: 'line', cls: 'move', points: [[start[0], cy - 20], start, [cx + 20, start[1]]] },
            arrow([cx + 20, start[1]], [cx + 20, cy + 2], 1),
            probeAt(...start),
        ];
        if (setOrigin) {
            shapes.push(text(cx + 6, cy - 6, 'X0 Y0', 'origin', 'start'));
        }
    }
    return mirror(shapes, flipX, flipY);
}

/**
 * @brief Draws a bore, seen from above.
 * @param axes - 'X', 'Y' or 'XY'
 * @param diameter - the hole's diameter, about, mm
 * @param setOrigin - whether the origin is set at the center
 * @param u - the text helpers from unitText()
 * @return the shapes
 */
function boreView(axes, setOrigin, diameter, u) {
    const r = 34;
    const p = [MID_X - 6, MID_Y + 5];
    const shapes = [stock(), text(MID_X, STOCK.y + 14, t('Stock')), { kind: 'circle', cls: 'hole', cx: MID_X, cy: MID_Y, r }];
    shapes.push({ kind: 'line', cls: 'origin', points: [[MID_X - 8, MID_Y], [MID_X + 8, MID_Y]] });
    shapes.push({ kind: 'line', cls: 'origin', points: [[MID_X, MID_Y - 8], [MID_X, MID_Y + 8]] });
    let touch = 0;
    if (axes.includes('X')) {
        const dx = Math.sqrt(r * r - (p[1] - MID_Y) ** 2);
        shapes.push(arrow([p[0] - 7, p[1]], [MID_X - dx + 2, p[1]], touch++));
        shapes.push(arrow([p[0] + 7, p[1]], [MID_X + dx - 2, p[1]], touch++));
    }
    if (axes.includes('Y')) {
        // After X, the probe is in the middle in X.
        const x = axes.includes('X') ? MID_X : p[0];
        const dy = Math.sqrt(r * r - (x - MID_X) ** 2);
        shapes.push(arrow([x, p[1] + 7], [x, MID_Y + dy - 2], touch++));
        shapes.push(arrow([x, p[1] - 7], [x, MID_Y - dy + 2], touch++));
    }
    shapes.push(probeAt(...p));
    shapes.push(text(MID_X + r + 6, MID_Y + 4, setOrigin ? t('center = 0') : t('center'), 'origin', 'start'));
    if (diameter > 0) {
        shapes.push(text(MID_X, STOCK.y + STOCK.h - 6, `⌀ ~${u.len(diameter)}`));
    }
    return shapes;
}

/**
 * @brief Draws the picture of a probing run.
 * @param operation - 'z', 'edge', 'corner' or 'bore'
 * @param profile - the probe
 * @param params - the run's parameters (edge, corner, inside, axes, setOrigin;
 *        sizes in mm; units 'G20' or 'G21' for the labels)
 * @return { view: 'top' | 'front', shapes }, or null without a probe
 */
export function probeDiagram(operation, profile, params = {}) {
    if (!profile) {
        return null;
    }
    const setOrigin = params.setOrigin !== false;
    const u = unitText(displayUnit(params.units));
    switch (operation) {
    case 'z':
        return { view: 'front', shapes: zSurface(profile, setOrigin, u) };
    case 'edge':
        return EDGES[params.edge] ? { view: 'top', shapes: edgeView(profile, params.edge, setOrigin) } : null;
    case 'corner':
        return { view: 'top', shapes: cornerView(params.corner || 'front-left', Boolean(params.inside), setOrigin, Number(params.pocketSize), u) };
    case 'bore':
        return { view: 'top', shapes: boreView(params.axes || 'XY', Boolean(params.setOrigin), Number(params.diameter), u) };
    default:
        return null;
    }
}
