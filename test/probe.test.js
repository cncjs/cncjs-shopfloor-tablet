import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    canDo, defaultProfile, defaultRelease, kindOperations, normalizeProfile, readProbeState, SCHEMA_VERSION,
} from '../src/js/probe/profiles.js';
import { buildPlan, computeResults, contactRadius, evaluate, searchWithMargin, validate } from '../src/js/probe/operations.js';
import { cncjsExpression, toGcode } from '../src/js/probe/grbl-dialect.js';

const plate = normalizeProfile({ id: 'plate', kind: 'plate', thickness: 20, wall: 0, search: 15, release: 1, retract: 5, slowFeed: 25 });
const probe3d = normalizeProfile({ id: 'p3d', kind: 'probe3d', tipDiameter: 2, search: 10, release: 1.5, retract: 2, slowFeed: 25 });

// Contacts for one two-pass touch: the fast pass, then the slow one that counts.
const touch = (fast, slow) => [fast, slow];

// Runs a plan's G-code the way cncjs would and returns what was set: walks
// the lines, takes the next contact for each G38.2, evaluates %global
// assignments and [expr] with the stored values.
function simulate(lines, contacts, state = { global: {}, params: { PRB: {} } }) {
    const { global, params } = state;
    const offsets = [];
    const gotos = [];
    let index = 0;
    const evalJs = (expr) => Function('global', 'params', `return (${expr});`)(global, params);
    for (const line of lines) {
        if (line === '%params.PRB.result=0') {
            params.PRB.result = 0;
        } else if (line.startsWith('%global.')) {
            const at = line.indexOf('=');
            global[line.slice('%global.'.length, at)] = evalJs(line.slice(at + 1));
        } else if (/G38\.2/.test(line)) {
            const c = contacts[index++];
            if (c) {
                params.PRB = { x: String(c.x), y: String(c.y), z: String(c.z), result: 1 };
            }
        } else if (/^G10 L2/.test(line) || /G53 G0/.test(line)) {
            const values = {};
            for (const [, axis, expr] of line.matchAll(/([XYZ])\[([^\]]+)\]/g)) {
                values[axis] = evalJs(expr);
            }
            (/^G10/.test(line) ? offsets : gotos).push(values);
        }
    }
    return { global, offsets, gotos, probes: index, state };
}

test('profiles take defaults and keep the operations to what the kind can do', () => {
    const p = normalizeProfile({ kind: 'plate', operations: ['z', 'bore'], fastFeed: -5, name: '  ' });
    assert.deepEqual(p.operations, ['z']);
    assert.equal(p.fastFeed, 100);
    assert.equal(p.name, 'Touch plate or block');
    assert.match(p.id, /^p-/);
    assert.deepEqual(kindOperations('probe3d'), ['z', 'edge', 'corner', 'bore']);
    assert.equal(normalizeProfile({ kind: 'nonsense' }).kind, 'plate');
    assert.equal(normalizeProfile({ switchType: 'maybe' }).switchType, 'NO');
    assert.equal(normalizeProfile({ switchType: 'NC' }).switchType, 'NC');
    assert.equal(canDo(defaultProfile('plate'), 'corner'), false);
    assert.equal(canDo(defaultProfile('needle'), 'bore'), true);
    assert.equal(defaultProfile('needle').conductiveOnly, true);
    assert.equal(defaultProfile('plate').fastFeed, 50);
    assert.equal(defaultProfile('plate').retract, 10);
});

test('the release distance defaults to three quarters of a 3D probe tip, else 1 mm', () => {
    assert.equal(defaultRelease('probe3d', 2), 1.5);
    assert.equal(defaultRelease('probe3d', 0), 1);
    assert.equal(defaultRelease('plate', 6), 1);
    assert.equal(defaultProfile('probe3d').release, 1.5);
    // A profile saved before the release distance existed gets the default;
    // its back-off value stays as the retract.
    const old = normalizeProfile({ kind: 'probe3d', tipDiameter: 4, retract: 2, slowProbe: false });
    assert.equal(old.release, 3);
    assert.equal(old.retract, 2);
    assert.equal('slowProbe' in old, false);
});

test('stored probe data is read even when missing or partial', () => {
    assert.deepEqual(readProbeState(undefined), { version: SCHEMA_VERSION, profiles: [] });
    const state = readProbeState({ version: 1, profiles: [{ id: 'a', kind: 'probe3d' }] });
    assert.equal(state.profiles[0].id, 'a');
    assert.equal(state.profiles[0].tipDiameter, 0);
});

test('expressions evaluate numbers, operators, parentheses and stored names', () => {
    assert.equal(evaluate('($a+$b)/2', { a: -10, b: 30 }), 10);
    assert.equal(evaluate('$a-1.5', { a: 2 }), 0.5);
    assert.equal(evaluate('-$a*2', { a: 3 }), -6);
    assert.ok(Number.isNaN(evaluate('$missing+1', {})));
    assert.ok(Number.isNaN(evaluate('1+', {})));
    assert.ok(Number.isNaN(evaluate('alert(1)', {})));
    assert.equal(cncjsExpression('($xm+$xp)/2'), '(global.probe_xm+global.probe_xp)/2');
});

test('validation explains what is missing', () => {
    assert.deepEqual(validate('z', plate, { wcs: 'G54' }), []);
    assert.match(validate('corner', plate, { wcs: 'G54' })[0], /not set up for corner/);
    assert.match(validate('z', plate, { wcs: 'G60' })[0], /work offset/);
    assert.deepEqual(validate('edge', probe3d, { wcs: 'G54' }), ['Choose an edge.']);
    assert.deepEqual(validate('corner', probe3d, { wcs: 'G54', corner: 'front-left' }), ['Set how far to move along the stock before probing.']);
    assert.match(validate('z', { ...plate, release: 0 }, { wcs: 'G54' })[0], /release distance/);
    assert.deepEqual(buildPlan('bore', probe3d, { wcs: 'G54' }).steps, []);
});

test('every touch has two passes, and only the slow one counts', () => {
    const plan = buildPlan('z', plate, { wcs: 'G54' });
    const lines = toGcode(plan);
    const probes = lines.filter((l) => l.includes('G38.2'));
    assert.deepEqual(probes, ['G91 G38.2 Z-15 F100', 'G91 G38.2 Z-2 F25']);
    const backOff = lines.indexOf('G91 G0 Z1');
    assert.ok(backOff > lines.indexOf(probes[0]) && backOff < lines.indexOf(probes[1]), 'backs off by the release distance in between');
    const contacts = touch({ x: 0, y: 0, z: -60.2 }, { x: 0, y: 0, z: -60.05 });
    assert.deepEqual(simulate(lines, contacts).offsets, [{ Z: -80.05 }]);
    assert.equal(computeResults(plan, contacts).origin.Z, -80.05);
});

test('the slow pass looks 1 mm past the release distance, however large it is', () => {
    const far = normalizeProfile({ ...probe3d, release: 6 });
    const lines = toGcode(buildPlan('edge', far, { wcs: 'G54', edge: 'left' }));
    assert.ok(lines.includes('G91 G0 X-6'));
    assert.ok(lines.includes('G91 G38.2 X7 F25'));
});

test('Z with a plate sets the surface the plate thickness below the contact', () => {
    const plan = buildPlan('z', plate, { wcs: 'G55' });
    const lines = toGcode(plan);
    assert.equal(lines[1], 'G21');
    assert.equal(lines[2], '%global.probe_zc=0/0');
    assert.ok(lines.includes('G91 G38.2 Z-15 F100'));
    assert.equal(lines[lines.indexOf('G91 G38.2 Z-15 F100') - 1], '%params.PRB.result=0');
    assert.ok(lines.includes('%global.probe_zc=params.PRB.result==1?+params.PRB.z:0/0'));
    assert.ok(lines.includes('G10 L2 P2 Z[global.probe_zc-20]'));
    assert.equal(lines.at(-2), 'G90 G53 G0 Z[global.probe_zc+5]', 'lifts to the retract above the touch');
    assert.equal(lines.at(-1), 'G90');
    const contacts = touch({ x: -100, y: -50, z: -60.3 }, { x: -100, y: -50, z: -60 });
    assert.deepEqual(simulate(lines, contacts).offsets, [{ Z: -80 }]);
    assert.deepEqual(computeResults(plan, contacts).origin, { Z: -80 });
});

test('an edge is offset by the tip radius toward the stock', () => {
    const leftLines = toGcode(buildPlan('edge', probe3d, { wcs: 'G54', edge: 'left' }));
    assert.ok(leftLines.includes('G91 G38.2 X10 F100'));
    assert.deepEqual(simulate(leftLines, touch({ x: -149.9, y: 0, z: 0 }, { x: -150, y: 0, z: 0 })).offsets, [{ X: -149 }]);

    const backLines = toGcode(buildPlan('edge', probe3d, { wcs: 'G54', edge: 'back' }));
    assert.ok(backLines.includes('G91 G38.2 Y-10 F100'));
    assert.deepEqual(simulate(backLines, touch({ x: 0, y: -20.1, z: 0 }, { x: 0, y: -20, z: 0 })).offsets, [{ Y: -21 }]);
    assert.equal(backLines.at(-2), 'G90 G53 G0 Y[global.probe_ec+2]', 'retracts away from the stock');
});

test('an edge with a plate uses the tool diameter and the plate wall', () => {
    const block = normalizeProfile({ ...plate, wall: 5 });
    assert.equal(contactRadius(block, { toolDiameter: 6 }), 3);
    const lines = toGcode(buildPlan('edge', block, { wcs: 'G54', edge: 'right', toolDiameter: 6 }));
    assert.deepEqual(simulate(lines, touch({ x: -40, y: 0, z: 0 }, { x: -40, y: 0, z: 0 })).offsets, [{ X: -48 }]);
});

test('an outside corner slides along the stock before each face', () => {
    const plan = buildPlan('corner', probe3d, { wcs: 'G54', corner: 'front-left', offset: 10 });
    const moves = toGcode(plan).filter((l) => /^G91 G[01] /.test(l) && !l.includes('G38'));
    assert.deepEqual(moves, [
        'G91 G1 Y10 F500',      // along the left face
        'G91 G0 X-1.5',         // release, first touch
        'G91 G1 Y-10 F500',     // back beside the corner
        'G91 G1 X12 F500',      // in front of the front face
        'G91 G0 Y-1.5',         // release, second touch
    ]);
    assert.ok(toGcode(plan).includes('G90 G53 G0 X[global.probe_cx-2]'), 'away from the left face, from its contact');
    assert.ok(toGcode(plan).includes('G90 G53 G0 Y[global.probe_cy-2]'), 'retracts from the front face');
    const contacts = [...touch({ x: -100, y: 0, z: 0 }, { x: -100, y: 0, z: 0 }), ...touch({ x: 0, y: -80, z: 0 }, { x: 0, y: -80, z: 0 })];
    assert.deepEqual(simulate(toGcode(plan), contacts).offsets, [{ X: -99, Y: -79 }]);
});

test('an inside corner probes toward both walls', () => {
    const lines = toGcode(buildPlan('corner', probe3d, { wcs: 'G54', corner: 'back-right', inside: true, pocketSize: 8 }));
    assert.ok(lines.includes('G91 G38.2 X10 F100'), 'the pocket width plus 2 mm');
    assert.ok(lines.includes('G91 G38.2 Y10 F100'));
    const contacts = [...touch({ x: -10, y: 0, z: 0 }, { x: -10, y: 0, z: 0 }), ...touch({ x: 0, y: -5, z: 0 }, { x: 0, y: -5, z: 0 })];
    assert.deepEqual(simulate(lines, contacts).offsets, [{ X: -9, Y: -4 }]);
});

test('a bore finds the center and the diameter, and sets the origin only when asked', () => {
    const plan = buildPlan('bore', probe3d, { wcs: 'G54', axes: 'XY', diameter: 20 });
    const lines = toGcode(plan);
    assert.ok(lines.includes('G91 G38.2 X-12 F100'), 'the radius plus a margin');
    assert.ok(lines.includes('G91 G38.2 X24 F100'), 'crosses the hole: the diameter plus a margin');
    assert.ok(lines.includes('G90 G53 G0 X[(global.probe_xm+global.probe_xp)/2]'));
    assert.equal(lines.filter((l) => l.startsWith('G10')).length, 0);
    const contacts = [
        ...touch({ x: -110, y: 0, z: 0 }, { x: -110, y: 0, z: 0 }), ...touch({ x: -90, y: 0, z: 0 }, { x: -90, y: 0, z: 0 }),
        ...touch({ x: 0, y: -60, z: 0 }, { x: 0, y: -60, z: 0 }), ...touch({ x: 0, y: -44, z: 0 }, { x: 0, y: -44, z: 0 }),
    ];
    assert.deepEqual(simulate(lines, contacts).gotos, [{ X: -100 }, { Y: -52 }]);
    assert.deepEqual(computeResults(plan, contacts).measures.map((m) => m.value), [-100, 22, 2, -52, 18, -2]);

    const zeroed = buildPlan('bore', probe3d, { wcs: 'G56', axes: 'X', setOrigin: true, diameter: 20 });
    assert.ok(toGcode(zeroed).includes('G10 L2 P3 X[(global.probe_xm+global.probe_xp)/2]'));
});

test('contacts reported in inches are converted, and the modal state is put back', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }), {
        reportInches: true, modal: { units: 'G20', distance: 'G91' },
    });
    assert.ok(lines.includes('%global.probe_zc=params.PRB.result==1?+params.PRB.z*25.4:0/0'));
    assert.deepEqual(lines.slice(-2), ['G91', 'G20']);
    assert.deepEqual(simulate(lines, touch({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: -1 })).offsets, [{ Z: -25.4 }]);
});

test('results stop where the run stopped', () => {
    const plan = buildPlan('bore', probe3d, { wcs: 'G54', axes: 'XY', diameter: 20 });
    const result = computeResults(plan, touch({ x: -110, y: 0, z: 0 }, { x: -110.1, y: 0, z: 0 }));
    assert.equal(result.values.xm, -110.1);
    assert.ok(result.measures.every((m) => Number.isNaN(m.value)));
    assert.deepEqual(toGcode({ steps: [] }), []);
});

test('a probe the controller rejects leaves no old contact behind', () => {
    const lines = toGcode(buildPlan('z', plate, { wcs: 'G54' }));
    // A first run leaves a contact in params.PRB and in the global.
    const first = simulate(lines, touch({ x: 0, y: 0, z: -60 }, { x: 0, y: 0, z: -60 }));
    assert.deepEqual(first.offsets, [{ Z: -80 }]);
    // In a second run the G38.2 lines are rejected (no new report): the offset
    // value is NaN, which Grbl refuses as a number, instead of the old contact.
    const second = simulate(lines, [], first.state);
    assert.equal(first.state.params.PRB.z, '-60', 'the old report is still there');
    assert.ok(Number.isNaN(second.offsets[0].Z));
});

test('the retract is measured from the touch, not from where the axis stopped', () => {
    // The axis stops a few microns past the contact; Grbl reports the contact.
    const lines = toGcode(buildPlan('z', normalizeProfile({ ...plate, thickness: 18.97, retract: 11.03 }), { wcs: 'G54' }));
    const run = simulate(lines, touch({ x: 0, y: 0, z: -60.2 }, { x: 0, y: 0, z: -60.004 }));
    const surface = run.offsets[0].Z;
    const end = run.gotos[0].Z;
    assert.equal(Math.round((end - surface) * 1000) / 1000, 30, 'work Z 30.000 = thickness + retract');
});

test('a pause before the slow pass lets the probe release', () => {
    const lines = toGcode(buildPlan('z', normalizeProfile({ ...plate, pause: 0.5 }), { wcs: 'G54' }));
    const order = ['G91 G0 Z1', 'G4 P0.5', 'G91 G38.2 Z-2 F25'].map((l) => lines.indexOf(l));
    assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], 'back off, wait, then the slow pass');
    const none = toGcode(buildPlan('z', normalizeProfile({ ...plate, pause: 0 }), { wcs: 'G54' }));
    assert.equal(none.some((l) => l.startsWith('G4')), false);
    assert.equal(normalizeProfile({}).pause, 0.5);
});

test('a probe that starts right after backing off a wall waits first', () => {
    const profile = normalizeProfile({ ...probe3d, pause: 2 });
    const bore = toGcode(buildPlan('bore', profile, { wcs: 'G54', axes: 'X', diameter: 20 }));
    const cross = bore.indexOf('G91 G38.2 X24 F100');
    const before = bore.slice(0, cross).filter((l) => !l.startsWith(';') && !l.startsWith('%'));
    assert.deepEqual(before.slice(-2), ['G91 G0 X1.5', 'G4 P2'], 'back off, wait, then cross the hole');
    const pocket = toGcode(buildPlan('corner', profile, { wcs: 'G54', corner: 'front-left', inside: true, pocketSize: 8 }));
    const second = pocket.indexOf('G91 G38.2 Y-10 F100');
    const prior = pocket.slice(0, second).filter((l) => !l.startsWith(';') && !l.startsWith('%'));
    assert.equal(prior.at(-1), 'G4 P2');
});

test('bores and pockets search as far as their size needs, with a margin', () => {
    assert.equal(searchWithMargin(5), 7, 'at least 2 mm');
    assert.equal(searchWithMargin(50), 60, 'a fifth of the size');
    assert.match(validate('bore', probe3d, { wcs: 'G54', axes: 'X' }).join(), /how large the hole is/);
    assert.match(validate('corner', probe3d, { wcs: 'G54', corner: 'front-left', inside: true }).join(), /how wide the pocket is/);
    const big = toGcode(buildPlan('bore', probe3d, { wcs: 'G54', axes: 'Y', diameter: 50 }));
    assert.ok(big.includes('G91 G38.2 Y-30 F100') && big.includes('G91 G38.2 Y60 F100'));
});

test('after a touch, every move on that axis is measured from the contact, unless another probe on it follows', () => {
    const cases = [
        ['z', plate, {}], ['edge', probe3d, { edge: 'left' }], ['edge', plate, { edge: 'back', toolDiameter: 6 }],
        ...['front-left', 'back-right'].flatMap((corner) => [
            ['corner', probe3d, { corner, offset: 10 }], ['corner', probe3d, { corner, inside: true, pocketSize: 30 }]]),
        ['bore', probe3d, { axes: 'XY', diameter: 20 }],
    ];
    for (const [operation, profile, params] of cases) {
        const steps = buildPlan(operation, profile, { wcs: 'G54', ...params }).steps;
        const touched = new Set();    // axes whose position is past a contact by the overshoot
        steps.forEach((step, i) => {
            if (step.kind === 'probe') {
                touched.add(step.axis);
            } else if (step.kind === 'goto') {
                touched.delete(step.axis);
            } else if (step.kind === 'move' && touched.has(step.axis)) {
                const next = steps.slice(i + 1).find((s) => s.kind === 'probe' || (s.kind === 'move' && s.axis === step.axis) || s.kind === 'goto');
                assert.ok(next?.kind === 'probe' && next.axis === step.axis,
                    `${operation} ${JSON.stringify(params)}: step ${i} moves ${step.axis} relative after a touch`);
            }
        });
        assert.equal(touched.size, 0, `${operation} ${JSON.stringify(params)}: ends at positions from the contacts`);
    }
});

test('a pocket corner ends exactly the back-off and the retract away from its walls', () => {
    const lines = toGcode(buildPlan('corner', probe3d, { wcs: 'G54', corner: 'front-left', inside: true, pocketSize: 30 }));
    // Each axis stops 15 microns past its contact; the end position does not depend on it.
    const run = simulate(lines, [...touch({ x: -100.01, y: 0, z: 0 }, { x: -100, y: 0, z: 0 }), ...touch({ x: 0, y: -50.01, z: 0 }, { x: 0, y: -50, z: 0 })]);
    assert.deepEqual(run.offsets, [{ X: -101, Y: -51 }]);
    assert.deepEqual(run.gotos, [{ X: -98 }, { Y: -48 }], 'X 2 mm and Y 2 mm off the walls, from the contacts');
});
