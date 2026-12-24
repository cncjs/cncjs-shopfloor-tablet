/*
 * Text colors the user can choose: the work and machine positions, and the
 * MDI messages (sent commands, replies, ok). Errors and alarms keep the
 * theme's danger color: a chosen color must never make an error look fine.
 *
 * As in the cncjs Axes widget, each color is kept per color mode, because a
 * color that reads well on a dark background washes out on a light one;
 * null means the normal text color. The presets are the ones cncjs offers
 * (app/components/ColorPicker/presets.js). The machine position is small
 * text, so its light-mode presets are the darker cncjs text presets, which
 * keep a 4.5:1 contrast.
 *
 * The colors reach the page as CSS custom properties on <html>
 * (--work-color-dark, --work-color-light, ...); app.css picks the pair for
 * the active color mode, so switching modes needs no JavaScript.
 */

import { t, mark } from './i18n.js';

const DARK_PRESETS = [
    '#84BE91', '#D6B171', '#75BBC4', '#87B2DC', '#B79BD5',
    '#E59090', '#DCA07A', '#B1BC78', '#D794B4', '#B0B0B0'
];

export const POSITION_COLOR_PRESETS = Object.freeze({
    work: {
        dark: DARK_PRESETS,
        light: [
            '#479263', '#B38438', '#338D98', '#5285B8', '#9171B1',
            '#BF6666', '#B57245', '#828D43', '#B2678B', '#858585'
        ]
    },
    machine: {
        dark: DARK_PRESETS,
        light: [
            '#36734A', '#865C21', '#246E78', '#386895', '#73568F',
            '#A44848', '#914F28', '#606B2D', '#90466C', '#636363'
        ]
    }
});

/** Minimum contrast: large text (the work position) 3:1, small text (everything else) 4.5:1. */
export const MIN_CONTRAST = Object.freeze({ work: 3, machine: 4.5, consoleSent: 4.5, consoleInfo: 4.5, consoleOk: 4.5 });

/**
 * The colors that can be chosen: the setting that holds { dark, light }, the
 * CSS name (--<css>-color-dark / -light), the presets, and what Settings shows.
 * Small text uses the darker presets in light mode.
 */
export const TEXT_COLOR_ROLES = Object.freeze({
    work: { setting: 'workPositionColor', css: 'work', presets: 'work', label: mark('Work position'), sample: '12.500', defaultTitle: mark('The normal text color') },
    machine: { setting: 'machinePositionColor', css: 'machine', presets: 'machine', label: mark('Machine position'), sample: 'MPos \u2212137.500', defaultTitle: mark('The muted text color') },
    consoleSent: { setting: 'consoleSentColor', css: 'console-sent', presets: 'machine', label: mark('Sent'), sample: '> G0 X10', defaultTitle: mark('The accent color') },
    consoleInfo: { setting: 'consoleInfoColor', css: 'console-info', presets: 'machine', label: mark('Replies'), sample: '[GC:G0 G54 G17]', defaultTitle: mark('The normal text color') },
    consoleOk: { setting: 'consoleOkColor', css: 'console-ok', presets: 'machine', label: 'ok', sample: 'ok', defaultTitle: mark('The muted text color') }
});

/**
 * @brief Accepts a color only in the #rrggbb form.
 * @param value - anything
 * @return the color, or null
 */
export function normalizeHexColor(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : null;
}

/**
 * @brief Cleans a { dark, light } pair read from storage.
 * @param colors - the stored value
 * @return { dark, light } with a color or null in each
 */
export function normalizeModeColors(colors) {
    return { dark: normalizeHexColor(colors?.dark), light: normalizeHexColor(colors?.light) };
}

/**
 * @brief Computes the relative luminance of a color (WCAG 2).
 * @param hex - a #rrggbb color
 * @return 0 (black) to 1 (white)
 */
function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * @brief Computes the contrast ratio of two colors (WCAG 2).
 * @param foreground - a #rrggbb color
 * @param background - a #rrggbb color
 * @return 1 to 21
 */
export function contrastRatio(foreground, background) {
    const a = luminance(foreground);
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * @brief Lists the CSS custom properties for the chosen text colors.
 * @param settings - the settings, with one { dark, light } entry per TEXT_COLOR_ROLES setting
 * @return property names mapped to a color, or null to remove the property
 */
export function positionColorProperties(settings) {
    const properties = {};
    for (const role of Object.values(TEXT_COLOR_ROLES)) {
        const colors = normalizeModeColors(settings[role.setting]);
        properties[`--${role.css}-color-dark`] = colors.dark;
        properties[`--${role.css}-color-light`] = colors.light;
    }
    return properties;
}

/**
 * @brief Puts the position colors on the page and keeps them up to date.
 * @param settings - the settings store
 * @param element - where the properties go, <html> by default
 */
export function applyPositionColors(settings, element = document.documentElement) {
    const apply = () => {
        for (const [name, value] of Object.entries(positionColorProperties(settings.get()))) {
            if (value) {
                element.style.setProperty(name, value);
            } else {
                element.style.removeProperty(name);
            }
        }
    };
    settings.subscribe(apply);
    apply();
}
