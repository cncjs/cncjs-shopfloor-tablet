import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    POSITION_COLOR_PRESETS, MIN_CONTRAST, normalizeHexColor, normalizeModeColors, contrastRatio, positionColorProperties
} from '../src/js/position-colors.js';

test('only #rrggbb colors are accepted', () => {
    assert.equal(normalizeHexColor('#84be91'), '#84BE91');
    assert.equal(normalizeHexColor('#fff'), null);
    assert.equal(normalizeHexColor('red'), null);
    assert.equal(normalizeHexColor('#84be91; background: url(x)'), null);
    assert.deepEqual(normalizeModeColors({ dark: '#123456', light: 'nope' }), { dark: '#123456', light: null });
    assert.deepEqual(normalizeModeColors(undefined), { dark: null, light: null });
});

test('contrast follows WCAG 2', () => {
    assert.equal(Math.round(contrastRatio('#000000', '#FFFFFF')), 21);
    assert.equal(contrastRatio('#777777', '#777777'), 1);
});

test('every preset is readable on this UI\'s surfaces', () => {
    const surfaces = { dark: '#252526', light: '#FFFFFF' };
    for (const kind of ['work', 'machine']) {
        for (const mode of ['dark', 'light']) {
            for (const color of POSITION_COLOR_PRESETS[kind][mode]) {
                assert.ok(contrastRatio(color, surfaces[mode]) >= MIN_CONTRAST[kind], `${kind} ${mode} ${color}`);
            }
        }
    }
});

test('the colors become CSS properties per mode; unset ones are removed', () => {
    const properties = positionColorProperties({
        workPositionColor: { dark: '#84BE91', light: null },
        machinePositionColor: { dark: 'bad', light: '#36734A' },
        consoleOkColor: { dark: '#B0B0B0', light: null }
    });
    assert.equal(properties['--work-color-dark'], '#84BE91');
    assert.equal(properties['--work-color-light'], null);
    assert.equal(properties['--machine-color-dark'], null);
    assert.equal(properties['--machine-color-light'], '#36734A');
    assert.equal(properties['--console-ok-color-dark'], '#B0B0B0');
    assert.equal(properties['--console-sent-color-dark'], null, 'roles without a setting are removed');
    assert.equal(Object.keys(properties).length, 10);
});

test('every role has its contrast minimum and presets', async () => {
    const { TEXT_COLOR_ROLES } = await import('../src/js/position-colors.js');
    for (const [kind, role] of Object.entries(TEXT_COLOR_ROLES)) {
        assert.ok(MIN_CONTRAST[kind] >= 3, kind);
        assert.ok(POSITION_COLOR_PRESETS[role.presets].dark.length > 0, kind);
    }
});
