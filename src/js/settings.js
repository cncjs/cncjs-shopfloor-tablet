/*
 * Settings of this UI, kept per device in localStorage.
 *
 * They are separate from the cncjs settings on purpose: a phone and a shop
 * tablet usually want different jog steps or color modes. Settings that
 * belong to the machine (macros, the cncjs color mode) are read from cncjs.
 */

export const STORAGE_KEY = 'cncjs-shopfloor-tablet';

export const DEFAULT_SETTINGS = Object.freeze({
    // 'cncjs' follows the color mode set in cncjs; 'light', 'dark' or 'system' override it.
    colorMode: 'cncjs',
    // The mode applied last time, used at startup to avoid a flash of the wrong colors.
    appliedColorMode: 'light',
    // Open the last port automatically when the page loads.
    autoConnect: true,
    port: '',
    baudrate: 115200,
    controllerType: 'Grbl',
    // Keep the page in full screen; re-entered on the next tap after the system leaves it.
    fullscreen: false,
    // Jogging. Step sizes in the controller's units; feeds in mm/min.
    metricSteps: [0.01, 0.1, 1, 10],
    imperialSteps: [0.001, 0.01, 0.1, 1],
    metricStep: 1,
    imperialStep: 0.1,
    jogFeedXY: 1000,
    jogFeedZ: 300,
    // Diagonal jog buttons move two axes at once; off by default, as in v2.
    jogDiagonals: false,
    // Hold a jog button to move until released (Grbl, see continuous-jog.js); off by default.
    jogContinuous: false,
    // Rotary axes (A, B, C): steps in degrees, feed in degrees/min.
    rotarySteps: [1, 5, 15, 90],
    rotaryStep: 5,
    jogFeedRotary: 1800,
    // The axis the right-hand jog column moves: 'Z', or a shown rotary axis.
    jogColumnAxis: 'Z',
    // Rotary axes the controller reports but that are not in use.
    hiddenAxes: [],
    // Colors of the work and machine positions per color mode; null is the normal text color.
    workPositionColor: { dark: null, light: null },
    machinePositionColor: { dark: null, light: null },
    // MDI message colors per color mode; null is the default (accent, text, muted).
    consoleSentColor: { dark: null, light: null },
    consoleInfoColor: { dark: null, light: null },
    consoleOkColor: { dark: null, light: null },
    // When the cncjs server stays unreachable: 'cncjs' (follow .cncrc
    // connectionRecovery.offlineFallback), 'on' (offline page after 30 s) or 'off'.
    offlineFallback: 'cncjs',
    // Toolpath preview: 'top' or 'angle'.
    toolpathView: 'top',
    // Where cncjs is, e.g. '/cnc/' behind a proxy; '' finds it by itself (see cnc-root.js).
    // Set with ?root=/cnc/ in the address, cleared with ?root=auto.
    cncRoot: '',
    // Language: 'auto' follows cncjs (then the browser), or a code from i18n.js LANGUAGES.
    language: 'auto',
    // Run tab card: 'toolpath' (the preview) or 'gcode' (the listing).
    runView: 'toolpath',
    // Spindle sheet: the last speed started from it, rpm.
    spindleSpeed: 10000,
    // MDI: recent commands (newest first), hide "ok" replies, use the device keyboard, confirm macros.
    mdiHistory: [],
    mdiRecentShown: 8,
    mdiHideOk: false,
    mdiNativeKeyboard: false,
    confirmMacros: true,
    // Files panel order: 'date' (newest first) or 'name'.
    filesSort: 'date',
    // Files panel: the folder last open, relative to the watch folder ('' is the top).
    filesFolder: '',
    // Probe tab: the last choices (probe, operation, sizes in mm, ...), see probe/job.js.
    probeJob: null,
    // Ask before Zero buttons change the work offset and before moving to X0 Y0.
    confirmZero: true
});

/**
 * @brief Reads the settings, filling in defaults for anything missing or unreadable.
 * @param storage - a Storage object, localStorage by default
 * @return the settings object
 */
export function loadSettings(storage = globalThis.localStorage) {
    try {
        const saved = JSON.parse(storage?.getItem(STORAGE_KEY) || '{}');
        return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
    } catch {
        return { ...DEFAULT_SETTINGS };
    }
}

/**
 * @brief Creates the settings store.
 * @param storage - a Storage object, localStorage by default
 * @return an object with get(), update(fields) and subscribe(listener)
 */
export function createSettings(storage = globalThis.localStorage) {
    let settings = loadSettings(storage);
    const listeners = new Set();

    return {
        /**
         * @brief Returns the current settings; treat them as read-only.
         * @return the settings object
         */
        get() {
            return settings;
        },

        /**
         * @brief Changes settings, saves them and notifies listeners.
         * @param fields - settings to change
         */
        update(fields) {
            settings = { ...settings, ...fields };
            try {
                storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
            } catch {
                // Private browsing or a full storage: keep working with the settings in memory.
            }
            for (const listener of [...listeners]) {
                listener(settings);
            }
        },

        /**
         * @brief Registers a listener called with the settings after every update.
         * @param listener - the function to call
         * @return a function that removes the listener
         */
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }
    };
}
