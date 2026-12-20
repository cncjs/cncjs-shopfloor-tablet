/*
 * Connection page: pick a serial port, controller and baud rate, and connect;
 * while connected, it shows the connection and offers Disconnect.
 *
 * - The last used port is opened automatically once per page load, if the
 *   setting allows it and the port is listed. A port another client already
 *   opened is joined, not reopened.
 * - After a lost port (power, cable) nothing reconnects by itself, matching
 *   cncjs: the operator checks the machine, then reconnects to the same port
 *   or disconnects to choose another one. The port list is hidden meanwhile,
 *   so the connection is not changed by accident.
 */

import { $, el } from '../dom.js';
import { describePortEntry, configuredPortName } from '../ports.js';

export const DEFAULT_BAUDRATES = [250000, 115200, 57600, 38400, 19200, 9600];
export const CONTROLLER_ORDER = ['Grbl', 'Marlin', 'Smoothie', 'TinyG'];

/**
 * @brief Combines the server's baud rates with the defaults, highest first, without duplicates.
 * @param serverBaudrates - baud rates configured in cncjs
 * @return the list of baud rates to offer
 */
export function baudrateOptions(serverBaudrates = []) {
    const all = [...serverBaudrates, ...DEFAULT_BAUDRATES].map(Number).filter((n) => Number.isFinite(n) && n > 0);
    return [...new Set(all)].sort((a, b) => b - a);
}

/**
 * @brief Orders the controllers the server supports in the usual cncjs order.
 * @param loadedControllers - controller types reported by the server
 * @return the controller types to offer
 */
export function controllerOptions(loadedControllers = []) {
    const known = CONTROLLER_ORDER.filter((type) => loadedControllers.includes(type));
    const others = loadedControllers.filter((type) => !CONTROLLER_ORDER.includes(type));
    const list = [...known, ...others];
    return list.length > 0 ? list : CONTROLLER_ORDER;
}

/**
 * @brief Decides whether to open a port automatically.
 * @param ports - ports reported by the server
 * @param settings - the settings
 * @return the port path to open, or '' to wait for the user
 */
export function autoConnectPort(ports, settings) {
    if (!settings.autoConnect || !settings.port) {
        return '';
    }
    return ports.some((p) => p.port === settings.port) ? settings.port : '';
}

/**
 * @brief Connects the connect panel to the model, connection and settings.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.settings - the settings store
 * @param options.root - the document
 */
export function mountConnectPanel({ model, connection, settings, root = document }) {
    const portList = $('#port-list', root);
    const controllerSeg = $('#controller-seg', root);
    const baudSelect = $('#baud-select', root);
    const autoToggle = $('#auto-connect', root);
    const connectButton = $('#connect-button', root);
    const refreshButton = $('#refresh-ports', root);
    const lostBanner = $('#lost-banner', root);
    const reconnectButton = $('#reconnect-button', root);
    const lostDisconnectButton = $('#lost-disconnect-button', root);
    const lostTitle = $('#lost-title', root);
    const autoRow = $('#auto-connect-row', root);
    const errorText = $('#connect-error', root);
    const noPorts = $('#no-ports', root);
    const title = $('#connect-title', root);
    const subtitle = $('#connect-subtitle', root);
    const form = $('#connect-form', root);
    const connectedCard = $('#connected-card', root);
    const connectedName = $('#connected-name', root);
    const connectedDetails = $('#connected-details', root);
    const disconnectButton = $('#disconnect-button', root);

    let selectedPort = settings.get().port;
    let autoConnectDone = false;

    /**
     * @brief Opens the selected port with the chosen controller and baud rate.
     */
    function connectSelected() {
        const { controllerType, baudrate } = settings.get();
        if (!selectedPort) {
            return;
        }
        settings.update({ port: selectedPort });
        connection.open(selectedPort, { controllerType, baudrate });
    }

    /**
     * @brief Opens the port that was lost again, with the controller and baud rate it had.
     */
    function reconnectLost() {
        const { port, controllerType, baudrate } = model.get().connection;
        if (port) {
            connection.open(port, { controllerType, baudrate });
        }
    }

    /**
     * @brief Rebuilds the port list.
     */
    function renderPorts() {
        const { ports } = model.get();
        if (!ports.some((p) => p.port === selectedPort)) {
            selectedPort = ports[0]?.port || '';
        }
        const { configuredPorts } = model.get().server;
        portList.replaceChildren(...ports.map((p) => {
            const checked = p.port === selectedPort;
            const { primary, secondary, named } = describePortEntry(p, configuredPorts);
            return el('label', { class: checked ? 'list-item selected' : 'list-item' },
                el('input', {
                    type: 'radio',
                    name: 'port',
                    value: p.port,
                    checked,
                    onchange: () => {
                        selectedPort = p.port;
                        renderPorts();
                        renderButton();
                    }
                }),
                el('span', { class: named ? 'grow port-name' : 'grow mono' }, primary),
                secondary ? el('span', { class: named ? 'label mono' : 'label' }, secondary) : null,
                p.inuse ? el('span', { class: 'label keep' }, 'in use') : null
            );
        }));
        noPorts.hidden = ports.length > 0;
    }

    /**
     * @brief Rebuilds the controller buttons.
     */
    function renderControllers() {
        const current = settings.get().controllerType;
        controllerSeg.replaceChildren(...controllerOptions(model.get().server.controllers).map((type) =>
            el('button', {
                type: 'button',
                'aria-pressed': type === current ? 'true' : 'false',
                onclick: () => settings.update({ controllerType: type })
            }, type)
        ));
    }

    /**
     * @brief Rebuilds the baud rate list.
     */
    function renderBaudrates() {
        const current = Number(settings.get().baudrate);
        baudSelect.replaceChildren(...baudrateOptions(model.get().server.baudrates).map((rate) =>
            el('option', { value: rate, selected: rate === current }, String(rate))
        ));
    }

    /**
     * @brief Switches between the connect form and the connected view, and updates the button, banner and error text.
     */
    function renderButton() {
        const conn = model.get().connection;
        const { configuredPorts } = model.get().server;
        const opening = conn.status === 'opening';
        const connected = conn.status === 'open' || conn.status === 'restoring';
        const lost = conn.lost && !connected;

        title.textContent = connected ? 'Connection' : 'Connect to controller';
        subtitle.hidden = connected || lost;
        form.hidden = connected || lost;
        autoRow.hidden = lost;
        connectButton.hidden = connected || lost;
        connectedCard.hidden = !connected;
        if (connected) {
            const name = configuredPortName(conn.port, configuredPorts);
            connectedName.textContent = name || conn.port;
            connectedDetails.textContent = [name ? conn.port : '', conn.controllerType, conn.baudrate].filter(Boolean).join(' · ');
        }
        disconnectButton.disabled = conn.status !== 'open';

        lostBanner.hidden = !lost;
        if (lost) {
            const name = configuredPortName(conn.port, configuredPorts) || conn.port;
            lostTitle.textContent = `Connection to ${name} was lost`;
            reconnectButton.disabled = opening;
            reconnectButton.textContent = opening ? 'Reconnecting…' : 'Reconnect';
            lostDisconnectButton.disabled = opening;
        }

        connectButton.disabled = opening || !selectedPort || model.get().server.status !== 'connected';
        connectButton.textContent = opening ? 'Connecting…' : 'Connect';
        errorText.hidden = !conn.error;
        errorText.textContent = conn.error;
    }

    /**
     * @brief Opens the last port once after the first port list arrives, if allowed.
     */
    function maybeAutoConnect() {
        if (autoConnectDone || model.get().server.status !== 'connected') {
            return;
        }
        autoConnectDone = true;
        const port = autoConnectPort(model.get().ports, settings.get());
        if (port) {
            selectedPort = port;
            connectSelected();
        }
    }

    connectButton.addEventListener('click', connectSelected);
    disconnectButton.addEventListener('click', () => connection.close());
    reconnectButton.addEventListener('click', reconnectLost);
    lostDisconnectButton.addEventListener('click', () => connection.dismissLost());
    refreshButton.addEventListener('click', () => connection.listPorts());
    baudSelect.addEventListener('change', () => settings.update({ baudrate: Number(baudSelect.value) }));
    autoToggle.addEventListener('click', () => settings.update({ autoConnect: !settings.get().autoConnect }));

    model.subscribe(['ports'], () => {
        renderPorts();
        renderButton();
        maybeAutoConnect();
    });
    model.subscribe(['server'], () => {
        renderPorts();
        renderControllers();
        renderBaudrates();
        renderButton();
    });
    model.subscribe(['connection'], renderButton);
    settings.subscribe((s) => {
        autoToggle.setAttribute('aria-checked', s.autoConnect ? 'true' : 'false');
        renderControllers();
    });

    autoToggle.setAttribute('aria-checked', settings.get().autoConnect ? 'true' : 'false');
    renderPorts();
    renderControllers();
    renderBaudrates();
    renderButton();
}
