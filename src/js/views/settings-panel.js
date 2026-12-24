/*
 * Settings panel: color mode, position and message colors, axes, jogging (step sizes, feeds, diagonal
 * buttons, confirmations), MDI (confirm macros), the connection (Disconnect, Close port,
 * Connect automatically), the offline page and installing. Full screen is
 * switched from the header (views/header.js).
 */

import { $, $$, el } from '../dom.js';
import { describePort } from './header.js';
import { describeInstall } from '../pwa.js';
import { parseSteps } from '../jog.js';
import { reportedExtraAxes } from './jog-panel.js';
import { describeOfflineFallback } from '../server-watch.js';
import { LANGUAGES, chooseLanguage, readCncjsLanguage, t, mark } from '../i18n.js';
import { parseRecentShown } from '../mdi.js';
import { POSITION_COLOR_PRESETS, MIN_CONTRAST, TEXT_COLOR_ROLES, contrastRatio, normalizeHexColor, normalizeModeColors } from '../position-colors.js';

/**
 * @brief Picks the step from a new list that is closest to the one selected before.
 * @param steps - the new step list, ascending
 * @param selected - the step selected before
 * @return a step from the list
 */
export function closestStep(steps, selected) {
    return steps.reduce((best, step) => (Math.abs(step - selected) < Math.abs(best - selected) ? step : best), steps[0]);
}

/**
 * @brief Reads a feed rate typed by the user.
 * @param text - the input
 * @return a positive whole number, or null when the input is not usable
 */
export function parseFeed(text) {
    const n = Math.round(Number(text));
    return Number.isFinite(n) && n > 0 ? n : null;
}

const COLOR_MODE_CHOICES = [
    { value: 'cncjs', label: mark('Follow cncjs'), hint: mark('Uses the color mode chosen in the full cncjs interface (Settings > General). If that is set to System, this device\'s light or dark setting decides.') },
    { value: 'light', label: mark('Light'), hint: mark('Always light on this device, whatever cncjs uses.') },
    { value: 'dark', label: mark('Dark'), hint: mark('Always dark on this device, whatever cncjs uses.') },
    { value: 'system', label: mark('Auto'), hint: mark('Follows this device\'s light or dark setting, whatever cncjs uses.') }
];

/**
 * @brief Connects the settings panel to the settings, the model and the connection.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.settings - the settings store
 * @param options.installer - the installer from createInstaller()
 * @param options.offline - { getCncjsValue(), isControlled() } for the offline page choice
 * @param options.version - the version of this UI, shown at the bottom
 * @param options.root - the document
 */
export function mountSettingsPanel({
    model, connection, settings, installer, version,
    offline = { getCncjsValue: () => null, isControlled: () => false }, root = document
}) {
    const offlineSeg = $('#offline-fallback-seg', root);
    const offlineHint = $('#offline-fallback-hint', root);
    const colorSeg = $('#color-mode-seg', root);
    const colorHint = $('#color-mode-hint', root);
    const colorModeNotes = $$('.color-mode-note', root);
    const colorChoices = Object.fromEntries(Object.keys(TEXT_COLOR_ROLES).map((kind) => [kind, $(`#${kind}-color`, root)]));
    const connectionLabel = $('#settings-connection', root);
    const connectionActions = $('#settings-connection-actions', root);
    const disconnectButton = $('#settings-disconnect', root);
    const closePortButton = $('#settings-close-port', root);
    const disconnectNote = $('#settings-disconnect-note', root);
    const autoToggle = $('#settings-auto-connect', root);
    const metricStepsInput = $('#metric-steps', root);
    const imperialStepsInput = $('#imperial-steps', root);
    const feedXYInput = $('#jog-feed-xy', root);
    const feedZInput = $('#jog-feed-z', root);
    const diagonalsToggle = $('#jog-diagonals', root);
    const continuousToggle = $('#jog-continuous', root);
    const languageSelect = $('#settings-language', root);
    const confirmZeroToggle = $('#confirm-zero', root);
    const confirmMacrosToggle = $('#confirm-macros', root);
    const recentShownInput = $('#mdi-recent-shown', root);
    const clearHistoryButton = $('#mdi-clear-history', root);
    const rotaryStepsInput = $('#rotary-steps', root);
    const feedRotaryInput = $('#jog-feed-rotary', root);
    const axesHint = $('#axes-hint', root);
    const axesToggles = $('#axes-toggles', root);

    const installStatus = $('#install-status', root);
    const installButton = $('#install-button', root);

    $('#app-version', root).textContent = version;
    installButton.addEventListener('click', () => installer.prompt());
    // Both lead back to the connection page, which shows the first tab again after connecting.
    disconnectButton.addEventListener('click', () => {
        connection.leave();
        window.location.hash = '#/connect';
    });
    closePortButton.addEventListener('click', () => {
        connection.close();
        window.location.hash = '#/connect';
    });
    autoToggle.addEventListener('click', () => settings.update({ autoConnect: !settings.get().autoConnect }));
    diagonalsToggle.addEventListener('click', () => settings.update({ jogDiagonals: !settings.get().jogDiagonals }));
    continuousToggle.addEventListener('click', () => settings.update({ jogContinuous: !settings.get().jogContinuous }));

    // Language: the page reloads, so every text is drawn again in the new one.
    const cncjsLanguage = chooseLanguage({ cncjs: readCncjsLanguage(window), browser: navigator.languages || [] });
    languageSelect.replaceChildren(
        el('option', { value: 'auto' }, t('Follow cncjs ({{language}})', { language: LANGUAGES[cncjsLanguage] })),
        ...Object.entries(LANGUAGES).map(([code, name]) => el('option', { value: code }, name)));
    languageSelect.value = settings.get().language in LANGUAGES ? settings.get().language : 'auto';
    languageSelect.addEventListener('change', () => {
        settings.update({ language: languageSelect.value });
        window.location.reload();
    });
    confirmZeroToggle.addEventListener('click', () => settings.update({ confirmZero: !settings.get().confirmZero }));
    confirmMacrosToggle.addEventListener('click', () => settings.update({ confirmMacros: !settings.get().confirmMacros }));
    recentShownInput.addEventListener('change', () => {
        const value = parseRecentShown(recentShownInput.value);
        if (value !== null) {
            settings.update({ mdiRecentShown: value });
        }
        renderJogging();
    });
    clearHistoryButton.addEventListener('click', () => settings.update({ mdiHistory: [] }));

    // Step lists and feeds are saved when the field is left; unusable input puts the old value back.
    metricStepsInput.addEventListener('change', () => {
        const steps = parseSteps(metricStepsInput.value);
        if (steps.length > 0) {
            settings.update({ metricSteps: steps, metricStep: closestStep(steps, settings.get().metricStep) });
        }
        renderJogging();
    });
    imperialStepsInput.addEventListener('change', () => {
        const steps = parseSteps(imperialStepsInput.value);
        if (steps.length > 0) {
            settings.update({ imperialSteps: steps, imperialStep: closestStep(steps, settings.get().imperialStep) });
        }
        renderJogging();
    });
    feedXYInput.addEventListener('change', () => {
        const feed = parseFeed(feedXYInput.value);
        if (feed) {
            settings.update({ jogFeedXY: feed });
        }
        renderJogging();
    });
    rotaryStepsInput.addEventListener('change', () => {
        const steps = parseSteps(rotaryStepsInput.value);
        if (steps.length > 0) {
            settings.update({ rotarySteps: steps, rotaryStep: closestStep(steps, settings.get().rotaryStep) });
        }
        renderJogging();
    });
    feedRotaryInput.addEventListener('change', () => {
        const feed = parseFeed(feedRotaryInput.value);
        if (feed) {
            settings.update({ jogFeedRotary: feed });
        }
        renderJogging();
    });
    feedZInput.addEventListener('change', () => {
        const feed = parseFeed(feedZInput.value);
        if (feed) {
            settings.update({ jogFeedZ: feed });
        }
        renderJogging();
    });

    /**
     * @brief Shows the choice for an unreachable server and what it means here.
     */
    function renderOfflineFallback() {
        const setting = settings.get().offlineFallback;
        offlineSeg.replaceChildren(...[['cncjs', t('Like cncjs')], ['on', t('Offline page')], ['off', t('Stay open')]].map(([value, label]) => el('button', {
            type: 'button',
            'aria-pressed': setting === value ? 'true' : 'false',
            onclick: () => settings.update({ offlineFallback: value })
        }, label)));
        offlineHint.textContent = describeOfflineFallback({
            setting, cncjsValue: offline.getCncjsValue(), controlled: offline.isControlled()
        });
    }

    /**
     * @brief Shows the axes beyond X, Y and Z that the controller reports, each with a switch to hide it.
     */
    let lastAxesKey = null;
    function renderAxes() {
        const { machine, connection: conn } = model.get();
        const extra = conn.status === 'open' ? reportedExtraAxes(machine) : [];
        const hidden = settings.get().hiddenAxes;
        const key = `${conn.status}|${extra.join()}|${hidden.join()}`;
        if (key === lastAxesKey) {
            return;
        }
        lastAxesKey = key;
        if (conn.status !== 'open') {
            axesHint.textContent = t('Connect to see which axes the controller reports.');
        } else if (extra.length === 0) {
            axesHint.textContent = t('The controller reports X, Y and Z.');
        } else {
            axesHint.textContent = t('The controller also reports {{extra}}. Hide axes that are not in use.', { extra: extra.join(', ') });
        }
        axesToggles.replaceChildren(...extra.map((axis) => el('span', { class: 'row axis-toggle' },
            el('span', {}, axis),
            el('button', {
                type: 'button',
                class: 'toggle',
                role: 'switch',
                'aria-checked': hidden.includes(axis) ? 'false' : 'true',
                'aria-label': t('Show {{axis}}', { axis }),
                onclick: () => {
                    const current = settings.get().hiddenAxes;
                    settings.update({ hiddenAxes: current.includes(axis) ? current.filter((a) => a !== axis) : [...current, axis] });
                }
            }))));
    }

    /**
     * @brief Rebuilds the color mode buttons and the explanation of the current choice.
     */
    function renderColorMode() {
        const current = settings.get().colorMode;
        colorSeg.replaceChildren(...COLOR_MODE_CHOICES.map(({ value, label, hint }) =>
            el('button', {
                type: 'button',
                title: t(hint),
                'aria-pressed': value === current ? 'true' : 'false',
                onclick: () => settings.update({ colorMode: value })
            }, t(label))
        ));
        colorHint.textContent = t((COLOR_MODE_CHOICES.find((c) => c.value === current) || COLOR_MODE_CHOICES[0]).hint);
    }

    /**
     * @brief Builds one color choice (see TEXT_COLOR_ROLES), for the color mode showing now.
     * @param kind - 'work', 'machine', 'consoleSent', 'consoleInfo' or 'consoleOk'
     */
    function renderColorChoice(kind) {
        const s = settings.get();
        const role = TEXT_COLOR_ROLES[kind];
        const key = role.setting;
        const mode = s.appliedColorMode === 'dark' ? 'dark' : 'light';
        const colors = normalizeModeColors(s[key]);
        const selected = colors[mode];
        const presets = POSITION_COLOR_PRESETS[role.presets][mode];
        const choose = (color) => settings.update({ [key]: { ...colors, [mode]: color } });
        const name = t(role.label);
        const sample = el('span', { class: `mono color-sample-${kind}`, 'aria-hidden': 'true' }, t(role.sample));
        const custom = el('input', {
            type: 'color',
            value: selected || (mode === 'dark' ? '#e4e4e4' : '#222222'),
            'aria-label': t('Other color for {{name}}', { name }),
            title: t('Pick another color')
        });
        custom.addEventListener('change', () => {
            const color = normalizeHexColor(custom.value);
            if (color) {
                choose(color);
            }
        });
        const isCustom = selected !== null && !presets.includes(selected);
        const swatches = el('div', { class: 'swatches' },
            el('button', {
                type: 'button',
                class: 'swatch swatch-default',
                'aria-pressed': selected === null ? 'true' : 'false',
                title: t(role.defaultTitle),
                onclick: () => choose(null)
            }, t('Default')),
            ...presets.map((color) => el('button', {
                type: 'button',
                class: 'swatch',
                style: `background: ${color}`,
                'aria-pressed': color === selected ? 'true' : 'false',
                'aria-label': color,
                title: color,
                onclick: () => choose(color)
            })),
            el('label', { class: `swatch swatch-custom${isCustom ? ' selected' : ''}`, style: isCustom ? `background: ${selected}` : '' },
                isCustom ? '' : '+', custom)
        );

        // A color picked by hand may be hard to read; the presets are not.
        const children = [el('div', { class: 'color-choice-head' }, el('span', {}, name), sample), swatches];
        const surface = normalizeHexColor(getComputedStyle(root.documentElement).getPropertyValue('--surface').trim());
        if (selected && surface) {
            const ratio = contrastRatio(selected, surface);
            if (ratio < MIN_CONTRAST[kind]) {
                children.push(el('p', { class: 'label', role: 'status', style: 'margin: 0; color: var(--warn)' },
                    t('Hard to read on this background (contrast {{ratio}}:1, {{min}}:1 or more is better).', { ratio: Math.floor(ratio * 10) / 10, min: MIN_CONTRAST[kind] })));
            }
        }
        colorChoices[kind].replaceChildren(...children);
    }

    /**
     * @brief Shows the position and message color choices and which color mode they are for.
     */
    function renderPositionColors() {
        const dark = settings.get().appliedColorMode === 'dark';
        for (const note of colorModeNotes) {
            note.textContent = dark
                ? t('For dark mode, which is showing now. Light mode keeps its own colors.')
                : t('For light mode, which is showing now. Dark mode keeps its own colors.');
        }
        for (const kind of Object.keys(TEXT_COLOR_ROLES)) {
            renderColorChoice(kind);
        }
    }

    /**
     * @brief Shows the current connection and, while open, Disconnect and Close port.
     */
    function renderConnection() {
        const { connection: conn, server } = model.get();
        const label = describePort(conn, server.configuredPorts);
        connectionLabel.textContent = label ? `${label} · ${conn.baudrate}` : t('Not connected');
        connectionActions.hidden = conn.status !== 'open';
        disconnectNote.hidden = conn.status !== 'open';
    }

    /**
     * @brief Shows the Connect automatically setting.
     */
    function renderAutoConnect() {
        autoToggle.setAttribute('aria-checked', settings.get().autoConnect ? 'true' : 'false');
    }

    /**
     * @brief Shows the jog settings, leaving a field alone while it is being edited.
     */
    function renderJogging() {
        const s = settings.get();
        const fields = [
            [metricStepsInput, s.metricSteps.join(', ')],
            [imperialStepsInput, s.imperialSteps.join(', ')],
            [feedXYInput, String(s.jogFeedXY)],
            [feedZInput, String(s.jogFeedZ)],
            [rotaryStepsInput, s.rotarySteps.join(', ')],
            [feedRotaryInput, String(s.jogFeedRotary)],
            [recentShownInput, String(s.mdiRecentShown)]
        ];
        for (const [input, value] of fields) {
            if (root.activeElement !== input) {
                input.value = value;
            }
        }
        diagonalsToggle.setAttribute('aria-checked', s.jogDiagonals ? 'true' : 'false');
        continuousToggle.setAttribute('aria-checked', s.jogContinuous ? 'true' : 'false');
        confirmZeroToggle.setAttribute('aria-checked', s.confirmZero ? 'true' : 'false');
        confirmMacrosToggle.setAttribute('aria-checked', s.confirmMacros ? 'true' : 'false');
        clearHistoryButton.disabled = s.mdiHistory.length === 0;
    }

    /**
     * @brief Shows whether and how the app can be installed.
     */
    function renderInstall() {
        const { text, canPrompt } = describeInstall(installer.get());
        installStatus.textContent = text;
        installButton.hidden = !canPrompt;
    }

    settings.subscribe(renderColorMode);
    settings.subscribe(renderPositionColors);
    settings.subscribe(renderAutoConnect);
    settings.subscribe(renderJogging);
    settings.subscribe(renderAxes);
    settings.subscribe(renderOfflineFallback);
    model.subscribe(['machine', 'connection'], renderAxes);
    installer.subscribe(renderInstall);
    renderInstall();
    model.subscribe(['connection', 'server'], renderConnection);
    renderColorMode();
    renderPositionColors();
    renderAutoConnect();
    renderJogging();
    renderAxes();
    renderOfflineFallback();
    renderConnection();
}
