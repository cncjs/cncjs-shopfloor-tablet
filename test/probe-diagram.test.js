import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DIAGRAM_SIZE, probeDiagram } from '../src/js/probe/diagram.js';
import { buildPlan } from '../src/js/probe/operations.js';
import { countProbes } from '../src/js/probe/run.js';
import { normalizeProfile } from '../src/js/probe/profiles.js';

const plate = normalizeProfile({ kind: 'plate', thickness: 20 });
const probe3d = normalizeProfile({ kind: 'probe3d', tipDiameter: 2 });

const cases = [
    ['z', plate, {}],
    ['z', probe3d, {}],
    ...['left', 'right', 'front', 'back'].flatMap((edge) => [['edge', plate, { edge, toolDiameter: 6 }], ['edge', probe3d, { edge }]]),
    ...['front-left', 'front-right', 'back-left', 'back-right'].flatMap((corner) => [
        ['corner', probe3d, { corner, offset: 10 }], ['corner', probe3d, { corner, inside: true, pocketSize: 30 }]]),
    ['bore', probe3d, { axes: 'X', diameter: 20 }],
    ['bore', probe3d, { axes: 'Y', diameter: 20 }],
    ['bore', probe3d, { axes: 'XY', diameter: 20 }],
];

/**
 * @brief Collects every point a shape uses.
 * @param shape - a diagram shape
 * @return [[x, y], ...]
 */
function pointsOf(shape) {
    switch (shape.kind) {
    case 'rect': return [[shape.x, shape.y], [shape.x + shape.w, shape.y + shape.h]];
    case 'circle': return [[shape.cx - shape.r, shape.cy - shape.r], [shape.cx + shape.r, shape.cy + shape.r]];
    case 'line': return shape.points;
    case 'arrow': return [shape.from, shape.to, ...shape.head];
    case 'text': return [[shape.x, shape.y]];
    default: return [];
    }
}

test('every operation draws one arrow per touch, in the order of the plan, inside the picture', () => {
    for (const [operation, profile, params] of cases) {
        const name = `${operation} ${profile.kind} ${JSON.stringify(params)}`;
        const diagram = probeDiagram(operation, profile, params);
        assert.ok(diagram, name);
        const touches = diagram.shapes.filter((s) => s.kind === 'arrow').map((s) => s.touch);
        const plan = buildPlan(operation, profile, { wcs: 'G54', ...params });
        assert.deepEqual(touches, [...touches.keys()], `${name}: touches numbered in order`);
        assert.equal(touches.length, countProbes(plan) / 2, `${name}: one arrow per two-pass touch`);
        // From above, the probe's start is marked; from the front, a plate run shows the tool instead.
        const expectedProbes = operation === 'z' && profile.kind === 'plate' ? 0 : 1;
        assert.equal(diagram.shapes.filter((s) => s.cls === 'probe').length, expectedProbes, `${name}: probe marked`);
        for (const [x, y] of diagram.shapes.flatMap(pointsOf)) {
            assert.ok(x >= 0 && x <= DIAGRAM_SIZE.width && y >= 0 && y <= DIAGRAM_SIZE.height, `${name}: (${x}, ${y}) inside`);
        }
    }
});

test('arrows point toward the face being probed', () => {
    const arrowOf = (operation, params) => probeDiagram(operation, probe3d, params).shapes.find((s) => s.kind === 'arrow');
    const dir = (a) => [Math.sign(a.to[0] - a.from[0]), Math.sign(a.to[1] - a.from[1])];
    // Screen y grows toward the front of the machine.
    assert.deepEqual(dir(arrowOf('edge', { edge: 'left' })), [1, 0]);
    assert.deepEqual(dir(arrowOf('edge', { edge: 'right' })), [-1, 0]);
    assert.deepEqual(dir(arrowOf('edge', { edge: 'front' })), [0, -1]);
    assert.deepEqual(dir(arrowOf('edge', { edge: 'back' })), [0, 1]);
    assert.deepEqual(dir(arrowOf('z', {})), [0, 1]);
    assert.deepEqual(dir(arrowOf('bore', { axes: 'X' })), [-1, 0], 'a bore probes X- first');
});

test('the origin is marked only when it is set', () => {
    const marks = (operation, params) => probeDiagram(operation, probe3d, params).shapes.filter((s) => s.cls === 'origin' && s.kind === 'text').map((s) => s.text);
    assert.deepEqual(marks('edge', { edge: 'front' }), ['Y0']);
    assert.deepEqual(marks('edge', { edge: 'front', setOrigin: false }), []);
    assert.deepEqual(marks('corner', { corner: 'back-right', offset: 10 }), ['X0 Y0']);
    assert.deepEqual(marks('bore', { axes: 'XY' }), ['center']);
    assert.deepEqual(marks('bore', { axes: 'XY', setOrigin: true }), ['center = 0']);
    assert.equal(probeDiagram('z', null, {}), null);
});
