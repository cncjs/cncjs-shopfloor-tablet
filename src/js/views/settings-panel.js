/*
 * Settings panel. For now: color mode and a link to the connection page;
 * jogging and the rest follow with their features.
 */

import { $, el } from '../dom.js';
import { describePort } from './header.js';
import { describeInstall } from '../pwa.js';

const COLOR_MODE_CHOICES = [
    { value: 'cncjs', label: 'Follow cncjs', hint: 'Uses the color mode chosen in the full cncjs interface (Settings > General). If that is set to System, this device\'s light or dark setting decides.' },
    { value: 'light', label: 'Light', hint: 'Always light on this device, whatever cncjs uses.' },
    { value: 'dark', label: 'Dark', hint: 'Always dark on this device, whatever cncjs uses.' },
    { value: 'system', label: 'Auto', hint: 'Follows this device\'s light or dark setting, whatever cncjs uses.' }
];

/**
 * @brief Connects the settings panel to the settings and the model.
 * @param options.model - the machine model
 * @param options.settings - the settings store
 * @param options.installer - the installer from createInstaller()
 * @param options.version - the version of this UI, shown at the bottom
 * @param options.root - the document
 */
export function mountSettingsPanel({ model, settings, installer, version, root = document }) {
    const colorSeg = $('#color-mode-seg', root);
    const colorHint = $('#color-mode-hint', root);
    const connectionLabel = $('#settings-connection', root);

    const installStatus = $('#install-status', root);
    const installButton = $('#install-button', root);

    $('#app-version', root).textContent = version;
    installButton.addEventListener('click', () => installer.prompt());

    /**
     * @brief Rebuilds the color mode buttons and the explanation of the current choice.
     */
    function renderColorMode() {
        const current = settings.get().colorMode;
        colorSeg.replaceChildren(...COLOR_MODE_CHOICES.map(({ value, label, hint }) =>
            el('button', {
                type: 'button',
                title: hint,
                'aria-pressed': value === current ? 'true' : 'false',
                onclick: () => settings.update({ colorMode: value })
            }, label)
        ));
        colorHint.textContent = (COLOR_MODE_CHOICES.find((c) => c.value === current) || COLOR_MODE_CHOICES[0]).hint;
    }

    /**
     * @brief Shows the current connection.
     */
    function renderConnection() {
        const { connection: conn, server } = model.get();
        const label = describePort(conn, server.configuredPorts);
        connectionLabel.textContent = label ? `${label} · ${conn.baudrate}` : 'Not connected';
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
    installer.subscribe(renderInstall);
    renderInstall();
    model.subscribe(['connection', 'server'], renderConnection);
    renderColorMode();
    renderConnection();
}
