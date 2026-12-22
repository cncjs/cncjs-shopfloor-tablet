import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    canDo, defaultProfile, kindOperations, normalizeProfile, readProbeState, SCHEMA_VERSION,
} from '../src/js/probe/profiles.js';
import { buildPlan, computeResults, contactRadius, evaluate, validate } from '../src/js/probe/operations.js';
import { cncjsExpression, toGcode } from '../src/js/probe/grbl-dialect.js';

const plate = normalizeProfile({ id: 'plate', kind: 'plate', thickness: 20, wall: 0, slowProbe: false, search: 15, retract: 2 });
const probe3d = normalizeProfile({ id: 'p3d', kind: 'probe3d', tipDiameter: 2, slowProbe: false, search: 10, retract: 2 });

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
    assert.equal(defaultProfile('plate').fastFeed, 50);
    assert.equal(defaultProfile('probe3d').retract, 1);
    assert.equal(canDo(defaultProfile('plate'), 'corner'), false);
    assert.equal(canDo(defaultProfile('needle'), 'bore'), true);
    assert.equal(defaultProfile('needle').conductiveOnly, true);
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
    const noRetract = normalizeProfile({ kind: 'probe3d', slowProbe: true, retract: 0 });
    assert.match(validate('z', noRetract, { wcs: 'G54' })[0], /back-off/);
    assert.deepEqual(buildPlan('bore', probe3d, { wcs: 'G54' }).steps, []);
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
    assert.ok(lines.includes('G91 G0 Z5'), 'lifts clear of the plate');
    assert.equal(lines.at(-1), 'G90');
    const run = simulate(lines, [{ x: -100, y: -50, z: -60 }]);
    assert.deepEqual(run.offsets, [{ Z: -80 }]);
    assert.deepEqual(computeResults(plan, [{ x: -100, y: -50, z: -60 }]).origin, { Z: -80 });
});

test('a slow probe backs off and probes again, and the slow contact counts', () => {
    const slow = normalizeProfile({ ...plate, slowProbe: true, slowFeed: 20, retract: 2 });
    const plan = buildPlan('z', slow, { wcs: 'G54' });
    const lines = toGcode(plan);
    const probes = lines.filter((l) => l.includes('G38.2'));
    assert.deepEqual(probes, ['G91 G38.2 Z-15 F100', 'G91 G38.2 Z-4 F20']);
    assert.ok(lines.indexOf('G91 G0 Z2') > lines.indexOf(probes[0]));
    const contacts = [{ x: 0, y: 0, z: -60.2 }, { x: 0, y: 0, z: -60.05 }];
    assert.deepEqual(simulate(lines, contacts).offsets, [{ Z: -80.05 }]);
    assert.equal(computeResults(plan, contacts).origin.Z, -80.05);
});

test('an edge is offset by the tip radius toward the stock', () => {
    const left = buildPlan('edge', probe3d, { wcs: 'G54', edge: 'left' });
    const leftLines = toGcode(left);
    assert.ok(leftLines.includes('G91 G38.2 X10 F100'));
    assert.deepEqual(simulate(leftLines, [{ x: -150, y: 0, z: 0 }]).offsets, [{ X: -149 }]);

    const back = buildPlan('edge', probe3d, { wcs: 'G54', edge: 'back' });
    const backLines = toGcode(back);
    assert.ok(backLines.includes('G91 G38.2 Y-10 F100'));
    assert.deepEqual(simulate(backLines, [{ x: 0, y: -20, z: 0 }]).offsets, [{ Y: -21 }]);
    assert.ok(backLines.includes('G91 G0 Y2'), 'backs off away from the stock');
});

test('an edge with a plate uses the tool diameter and the plate wall', () => {
    const block = normalizeProfile({ ...plate, wall: 5 });
    assert.equal(contactRadius(block, { toolDiameter: 6 }), 3);
    const lines = toGcode(buildPlan('edge', block, { wcs: 'G54', edge: 'right', toolDiameter: 6 }));
    assert.deepEqual(simulate(lines, [{ x: -40, y: 0, z: 0 }]).offsets, [{ X: -48 }]);
});

test('an outside corner slides along the stock before each face', () => {
    const plan = buildPlan('corner', probe3d, { wcs: 'G54', corner: 'front-left', offset: 10 });
    const lines = toGcode(plan).filter((l) => !l.startsWith(';') && !l.startsWith('%params') && !l.endsWith('=0/0'));
    assert.deepEqual(lines.slice(1, 9), [
        'G91 G1 Y10 F500',
        'G91 G38.2 X10 F100',
        '%global.probe_cx=params.PRB.result==1?+params.PRB.x:0/0',
        'G91 G0 X-2',
        'G91 G1 Y-10 F500',
        'G91 G1 X12 F500',
        'G91 G38.2 Y10 F100',
        '%global.probe_cy=params.PRB.result==1?+params.PRB.y:0/0',
    ]);
    const run = simulate(toGcode(plan), [{ x: -100, y: 0, z: 0 }, { x: 0, y: -80, z: 0 }]);
    assert.deepEqual(run.offsets, [{ X: -99, Y: -79 }]);
});

test('an inside corner probes toward both walls', () => {
    const plan = buildPlan('corner', probe3d, { wcs: 'G54', corner: 'back-right', inside: true });
    const lines = toGcode(plan);
    assert.ok(lines.includes('G91 G38.2 X10 F100'));
    assert.ok(lines.includes('G91 G38.2 Y10 F100'));
    assert.deepEqual(simulate(lines, [{ x: -10, y: 0, z: 0 }, { x: 0, y: -5, z: 0 }]).offsets, [{ X: -9, Y: -4 }]);
});

test('a bore finds the center and the diameter, and sets the origin only when asked', () => {
    const plan = buildPlan('bore', probe3d, { wcs: 'G54', axes: 'XY' });
    const lines = toGcode(plan);
    assert.ok(lines.includes('G91 G38.2 X-10 F100'));
    assert.ok(lines.includes('G91 G38.2 X22 F100'), 'crosses the hole');
    assert.ok(lines.includes('G90 G53 G0 X[(global.probe_xm+global.probe_xp)/2]'));
    assert.equal(lines.filter((l) => l.startsWith('G10')).length, 0);
    const contacts = [{ x: -110, y: 0, z: 0 }, { x: -90, y: 0, z: 0 }, { x: 0, y: -60, z: 0 }, { x: 0, y: -44, z: 0 }];
    const run = simulate(lines, contacts);
    assert.deepEqual(run.gotos, [{ X: -100 }, { Y: -52 }]);
    const result = computeResults(plan, contacts);
    assert.deepEqual(result.measures.map((m) => m.value), [-100, 22, -52, 18]);

    const zeroed = buildPlan('bore', probe3d, { wcs: 'G56', axes: 'X', setOrigin: true });
    assert.ok(toGcode(zeroed).includes('G10 L2 P3 X[(global.probe_xm+global.probe_xp)/2]'));
});

test('contacts reported in inches are converted, and the modal state is put back', () => {
    const lines = toGcode(buildPlan('z', probe3d, { wcs: 'G54' }), {
        reportInches: true, modal: { units: 'G20', distance: 'G91' },
    });
    assert.ok(lines.includes('%global.probe_zc=params.PRB.result==1?+params.PRB.z*25.4:0/0'));
    assert.deepEqual(lines.slice(-2), ['G91', 'G20']);
    assert.deepEqual(simulate(lines, [{ x: 0, y: 0, z: -1 }]).offsets, [{ Z: -25.4 }]);
});

test('results stop where the run stopped', () => {
    const plan = buildPlan('bore', probe3d, { wcs: 'G54', axes: 'XY' });
    const result = computeResults(plan, [{ x: -110, y: 0, z: 0 }]);
    assert.equal(result.values.xm, -110);
    assert.ok(result.measures.every((m) => Number.isNaN(m.value)));
    assert.deepEqual(toGcode({ steps: [] }), []);
});

test('a probe the controller rejects leaves no old contact behind', () => {
    const plan = buildPlan('z', plate, { wcs: 'G54' });
    const lines = toGcode(plan);
    // A first run leaves a contact in params.PRB and in the global.
    const first = simulate(lines, [{ x: 0, y: 0, z: -60 }]);
    assert.deepEqual(first.offsets, [{ Z: -80 }]);
    // In a second run the G38.2 is rejected (no new report): the offset value is NaN,
    // which Grbl refuses as a number, instead of the old contact.
    const second = simulate(lines, [], first.state);
    assert.equal(first.state.params.PRB.z, '-60', 'the old report is still there');
    assert.ok(Number.isNaN(second.offsets[0].Z));
});
