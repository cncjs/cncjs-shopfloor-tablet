/*
 * Light and dark color mode.
 *
 * By default the page follows the color mode chosen in cncjs (Settings >
 * General > Color mode, stored on the server as state.colorMode with the
 * values 'system', 'light' or 'dark'). The user can override it per device.
 * The applied mode is set as data-color-mode on <html>, like cncjs does.
 *
 * index.html applies the mode used last time before the page renders, so a
 * dark page does not flash light while the server answers.
 */

import { apiGet } from './session.js';

export const COLOR_MODE_CHOICES = ['cncjs', 'light', 'dark', 'system'];

/**
 * @brief Works out whether the page should be light or dark.
 * @param choice - the setting: 'cncjs', 'light', 'dark' or 'system'
 * @param cncjsMode - the color mode stored in cncjs: 'system', 'light' or 'dark'
 * @param prefersDark - whether the device prefers a dark color scheme
 * @return 'light' or 'dark'
 */
export function resolveColorMode(choice, cncjsMode, prefersDark) {
    const mode = choice === 'cncjs' ? cncjsMode : choice;
    if (mode === 'light' || mode === 'dark') {
        return mode;
    }
    return prefersDark ? 'dark' : 'light';
}

/**
 * @brief Creates the color mode controller.
 * @param options.settings - the settings store
 * @param options.win - the window, for matchMedia and visibility changes
 * @param options.fetchFn - fetch implementation, for tests
 * @return an object with apply(), setSession() and refreshFromCncjs()
 */
export function createColorMode({ settings, win = globalThis.window, fetchFn = globalThis.fetch }) {
    const media = win?.matchMedia?.('(prefers-color-scheme: dark)');
    let token = '';
    let root = '/';
    // null until cncjs has answered; until then the mode applied last time stands.
    let cncjsMode = null;

    /**
     * @brief Applies the current setting to the page and remembers the result for the next load.
     */
    function apply() {
        const { colorMode, appliedColorMode } = settings.get();
        const mode = colorMode === 'cncjs' && cncjsMode === null
            ? (appliedColorMode === 'dark' ? 'dark' : 'light')
            : resolveColorMode(colorMode, cncjsMode, !!media?.matches);
        const root = win.document.documentElement;
        root.setAttribute('data-color-mode', mode);
        const themeColor = win.document.querySelector('meta[name="theme-color"]');
        if (themeColor) {
            themeColor.setAttribute('content', getComputedStyleValue(win, '--surface') || (mode === 'dark' ? '#252526' : '#ffffff'));
        }
        if (settings.get().appliedColorMode !== mode) {
            settings.update({ appliedColorMode: mode });
        }
    }

    /**
     * @brief Reads the color mode from cncjs and applies it if the setting follows cncjs.
     * @return {Promise} resolving when done; errors fall back to the device preference
     */
    async function refreshFromCncjs() {
        if (!token) {
            return;
        }
        try {
            const value = await apiGet('/api/state?key=colorMode', { token, root, fetchFn });
            cncjsMode = typeof value === 'string' ? value : 'system';
        } catch {
            // cncjs answers 404 when the color mode was never saved: use the device preference.
            cncjsMode = 'system';
        }
        apply();
    }

    media?.addEventListener?.('change', apply);
    settings.subscribe(() => apply());
    // The color mode may have changed in cncjs while this device was asleep.
    win?.document?.addEventListener?.('visibilitychange', () => {
        if (win.document.visibilityState === 'visible' && settings.get().colorMode === 'cncjs') {
            refreshFromCncjs();
        }
    });

    /**
     * @brief Sets the session used to read the cncjs color mode.
     * @param session.token - session token from signIn()
     * @param session.root - the cncjs root (see cnc-root.js)
     */
    function setSession(session) {
        token = session.token || '';
        root = session.root || '/';
    }

    return { apply, setSession, refreshFromCncjs };
}

/**
 * @brief Reads a CSS custom property from the root element.
 * @param win - the window
 * @param name - property name, e.g. '--surface'
 * @return the trimmed value, or '' when it cannot be read
 */
function getComputedStyleValue(win, name) {
    try {
        return win.getComputedStyle(win.document.documentElement).getPropertyValue(name).trim();
    } catch {
        return '';
    }
}
