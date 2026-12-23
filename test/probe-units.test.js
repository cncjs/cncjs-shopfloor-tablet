import { test } from 'node:test';
import assert from 'node:assert/strict';

import { displayUnit, feedNumber, fromDisplay, lengthNumber, toDisplay, unitText } from '../src/js/probe/units.js';
import { buildPlan } from '../src/js/probe/operations.js';
import { normalizeProfile } from '../src/js/probe/profiles.js';
import { toGcode } from '../src/js/probe/grbl-dialect.js';
import { probeDiagram } from '../src/js/probe/diagram.js';
import { describeProfile, readProfileForm } from '../src/js/views/probe-profiles.js';

test('the display unit follows G20/G21', () => {
    assert.equal(displayUnit('G20'), 'in');
    assert.equal(displayUnit('G21'), 'mm');
    assert.equal(displayUnit(undefined), 'mm');
});

test('lengths and feeds convert and round for showing', () => {
    assert.equal(toDisplay(25.4, 'in'), 1);
    assert.equal(lengthNumber(10, 'in'), '0.3937');
    assert.equal(lengthNumber(10.12345, 'mm'), '10.123');
    assert.equal(feedNumber(100, 'in'), '3.9');
    assert.equal(feedNumber(100, 'mm'), '100');
    assert.equal(unitText('in').feed(254), '10 in/min');
    assert.equal(unitText('mm').signedLen(-1.5), '-1.5 mm');
});

test('a value shown in inches and saved unchanged keeps its millimeters', () => {
    assert.equal(fromDisplay(toDisplay(20, 'in'), 'in'), 20);
    assert.equal(fromDisplay(toDisplay(18.97, 'in'), 'in'), 18.97);
    assert.equal(fromDisplay(0.5, 'in'), 12.7);
    assert.equal(fromDisplay(12.7, 'mm'), 12.7);
});

const probe = normalizeProfile({ kind: 'probe3d', tipDiameter: 2 });
const params = { wcs: 'G54', axes: 'XY', diameter: 25.4, units: 'G20' };

test('in G20 the steps read in inches, the G-code stays in mm', () => {
    const inch = buildPlan('bore', probe, params);
    const metric = buildPlan('bore', probe, { ...params, units: 'G21' });
    assert.match(inch.steps[0].say, /in at [\d.]+ in\/min$/);
    assert.match(metric.steps[0].say, /mm at [\d.]+ mm\/min$/);
    assert.ok(inch.measures.some((m) => m.label === 'Off the expected 1 in, in X'));
    const code = (plan) => toGcode(plan, { modal: { units: 'G20' } }).filter((line) => !line.startsWith(';'));
    assert.deepEqual(code(inch), code(metric));
    assert.ok(code(inch).includes('G21'));
});

test('the picture labels follow the units', () => {
    const labels = (p) => probeDiagram('bore', probe, p).shapes.filter((s) => s.kind === 'text').map((s) => s.text);
    assert.ok(labels(params).includes('⌀ ~1 in'));
    assert.ok(labels({ ...params, units: 'G21' }).includes('⌀ ~25.4 mm'));
    const plate = normalizeProfile({ kind: 'plate', thickness: 25.4 });
    const zLabels = probeDiagram('z', plate, { units: 'G20' }).shapes.filter((s) => s.kind === 'text').map((s) => s.text);
    assert.ok(zLabels.includes('plate 1 in'));
});

test('the probe sheet reads lengths and feeds typed in inches', () => {
    const draft = { ...normalizeProfile({ kind: 'plate', name: 'Plate' }) };
    const text = { thickness: '0.75', wall: '0', tipDiameter: '0', fastFeed: '2', slowFeed: '1', search: '0.5', release: '0.04', pause: '0.5', retract: '0.25', moveFeed: '20' };
    const { profile, problems } = readProfileForm(draft, text, 'in');
    assert.deepEqual(problems, []);
    assert.equal(profile.thickness, 19.05);
    assert.equal(profile.fastFeed, 50.8);
    assert.equal(profile.pause, 0.5);
    assert.equal(describeProfile(profile, 'in'), 'Touch plate or block · 0.75 in thick · Z surface, Edge');
});
