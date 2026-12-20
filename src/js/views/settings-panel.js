/*
 * Settings panel. For now: color mode and a link to the connection page;
 * jogging and the rest follow with their features.
 */

import { $, el } from '../dom.js';
import { describePort } from './header.js';

const COLOR_MODE_LABELS = [
    ['cncjs', 'Follow cncjs'],
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['system', 'Auto']
];

/**
 * @brief Connects the settings panel to the settings and the model.
 * @param options.model - the machine model
 * @param options.settings - the settings store
 * @param options.version - the version of this UI, shown at the bottom
 * @param options.root - the document
 */
export function mountSettingsPanel({ model, settings, version, root = document }) {
    const colorSeg = $('#color-mode-seg', root);
    const connectionLabel = $('#settings-connection', root);

    $('#app-version', root).textContent = version;

    /**
     * @brief Rebuilds the color mode buttons.
     */
    function renderColorMode() {
        const current = settings.get().colorMode;
        colorSeg.replaceChildren(...COLOR_MODE_LABELS.map(([value, label]) =>
            el('button', {
                type: 'button',
                'aria-pressed': value === current ? 'true' : 'false',
                onclick: () => settings.update({ colorMode: value })
            }, label)
        ));
    }

    /**
     * @brief Shows the current connection.
     */
    function renderConnection() {
        const conn = model.get().connection;
        const label = describePort(conn);
        connectionLabel.textContent = label ? `${label} · ${conn.baudrate}` : 'Not connected';
    }

    settings.subscribe(renderColorMode);
    model.subscribe(['connection'], renderConnection);
    renderColorMode();
    renderConnection();
}
