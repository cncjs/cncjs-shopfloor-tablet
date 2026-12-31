import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWords, parseProgram, checkFit, grblTravel } from '../src/js/toolpath.js';

const close = (a, b, eps = 1e-3) => Math.abs(a - b) < eps;

test('words are read with or without spaces', () => {
    assert.deepEqual(parseWords('G1X10 Y-2.5 f600'), [['G', 1], ['X', 10], ['Y', -2.5], ['F', 600]]);
    assert.deepEqual(parseWords('G0 Z.5'), [['G', 0], ['Z', 0.5]]);
});

test('lines and rapids are recorded with their program line, blank lines not counted', () => {
    const p = parseProgram('G21 G90\n\nG0 X10 Y0 (rapid)\nG1 X10 Y20 F600 ; cut\n\nX0\n');
    assert.equal(p.totalLines, 4);
    assert.equal(p.count, 3);
    assert.deepEqual([...p.kinds], [0, 1, 1]);
    assert.deepEqual([...p.lines], [1, 2, 3]);
    assert.deepEqual([...p.coords.slice(12, 18)], [10, 20, 0, 0, 20, 0]);
    assert.deepEqual(p.cutBounds, { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 20, z: 0 } });
});

test('[TPV-06] inches, relative moves and G92 are followed', () => {
    const p = parseProgram('G20\nG1 X1\nG91\nG1 X1\nG90 G21\nG92 X0\nG1 X10');
    const ends = [];
    for (let i = 0; i < p.count; i++) ends.push(p.coords[i * 6 + 3]);
    assert.ok(close(ends[0], 25.4) && close(ends[1], 50.8));
    assert.ok(close(ends[2], 60.8), `G92 X0 at 50.8, then X10 → 60.8 (got ${ends[2]})`);
});

test('[TPV-06] arcs: IJK quarter circle and R form reach the end with the bulge in the box', () => {
    const p = parseProgram('G17 G1 X10 Y0\nG3 X0 Y10 I-10 J0');
    assert.ok(p.count > 10);
    const last = p.count - 1;
    assert.ok(close(p.coords[last * 6 + 3], 0) && close(p.coords[last * 6 + 4], 10));
    const mid = Math.floor((p.count - 1) / 2) + 1;
    assert.ok(Math.hypot(p.coords[mid * 6], p.coords[mid * 6 + 1]) > 9.99, 'points lie on the circle');
    const full = parseProgram('G1 X10 Y0\nG2 X10 Y0 I-10 J0');
    assert.ok(close(full.bounds.min.x, -10, 0.05) && close(full.bounds.min.y, -10, 0.05) && close(full.bounds.max.y, 10, 0.05), 'full circle');
    const r = parseProgram('G1 X0 Y0\nG2 X10 Y0 R5');
    assert.ok(close(r.bounds.max.y, 5, 0.05), `clockwise R arc bulges to +Y (got ${r.bounds.max.y})`);
});

test('G53, G28 and comment-only lines do not draw', () => {
    const p = parseProgram('G53 G0 Z0\nG28\n(only a comment)\nG0 X5');
    assert.equal(p.count, 1);
    assert.deepEqual([...p.lines], [3]);
});

test('[TPV-03] the fit check moves the program into machine coordinates', () => {
    const travel = { x: 300, y: 300, z: 80 };
    const bounds = { min: { x: 0, y: 0, z: -3 }, max: { x: 100, y: 50, z: 5 } };
    assert.deepEqual(checkFit(bounds, { travel, workOffset: { x: -150, y: -100, z: -40 } }), { fits: true, over: [] });
    const result = checkFit(bounds, { travel, workOffset: { x: -50, y: -100, z: -2 } });
    assert.equal(result.fits, false);
    assert.deepEqual(result.over.map((o) => `${o.axis}${o.side}${o.by.toFixed(1)}`), ['X+50.0', 'Z+3.0']);
    assert.equal(checkFit(bounds, { travel: null, workOffset: { x: 0, y: 0, z: 0 } }), null);
    assert.deepEqual(grblTravel({ settings: { $130: '300.000', $131: '300', $132: '80' } }), travel);
    assert.equal(grblTravel({ settings: { $130: '300' } }), null);
});

test('[TPV-03] the size line gives the cut size, Z range and the fit', async () => {
    const { describeProgramSize } = await import('../src/js/views/run-panel.js');
    const parsed = parseProgram('G0 Z5\nG1 Z-1.5 F300\nG1 X80 Y40\nG0 Z5');
    assert.deepEqual(describeProgramSize(parsed, null, 'mm'), { text: '80.0 × 40.0 mm, Z \u22121.50 to 5.00', fitText: '', fits: null });
    assert.equal(describeProgramSize(parsed, { fits: true, over: [] }, 'mm').fitText, 'fits the machine');
    const over = describeProgramSize(parsed, { fits: false, over: [{ axis: 'Y', side: '+', by: 138 }, { axis: 'Z', side: '+', by: 3 }] }, 'mm');
    assert.equal(over.fitText, 'Y runs 138.0 mm past the +Y travel (and 1 more)');
    assert.match(describeProgramSize(parsed, null, 'in').text, /^3\.150 × 1\.575 in/);
    assert.equal(describeProgramSize(parseProgram('M3 S1000'), null, 'mm').text, 'No moves');
});
