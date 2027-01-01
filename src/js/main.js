/*
 * Entry point: signs in, connects to cncjs and wires the views together.
 */

import { createModel } from './model.js';
import { CncConnection } from './connection.js';
import { signIn, loginUrl, apiRequest } from './session.js';
import { findCncRoot, loadSocketIoClient, cncUrl } from './cnc-root.js';
import { createSettings } from './settings.js';
import { initLanguage, t, translatePage } from './i18n.js';
import { applyPositionColors } from './position-colors.js';
import { createColorMode } from './color-mode.js';
import { createRouter } from './router.js';
import { mountHeader } from './views/header.js';
import { mountConnectPanel } from './views/connect.js';
import { mountSettingsPanel } from './views/settings-panel.js';
import { mountJogPanel } from './views/jog-panel.js';
import { createConfirm } from './views/confirm.js';
import { mountFilesPanel } from './views/files-panel.js';
import { mountRunPanel } from './views/run-panel.js';
import { mountMdiPanel } from './views/mdi-panel.js';
import { createOfflineFallback, readCncjsOfflineFallback } from './server-watch.js';
import { registerServiceWorker, createInstaller } from './pwa.js';
import { createFullscreen } from './fullscreen.js';
import { createWakeLock, wantsScreenOn } from './wake-lock.js';
import { createProbeStore } from './probe/store.js';
import { mountProbeProfiles } from './views/probe-profiles.js';
import { mountProbePanel } from './views/probe-panel.js';
import { mountSpindleSheet } from './views/spindle-sheet.js';

export const VERSION = '3.0.0-alpha.3'; // keep in step with package.json (test/package.test.js)

/**
 * @brief Shows a message that stops the app, e.g. when the server cannot be reached.
 * @param message - the text to show
 */
function showFatal(message) {
    const box = document.getElementById('fatal');
    box.querySelector('[data-fatal-text]').textContent = message;
    box.hidden = false;
    for (const panel of document.querySelectorAll('[data-panel]')) {
        panel.hidden = true;
    }
}

/**
 * @brief Returns whether a Socket.IO error means the session is no longer valid.
 * @param reason - the error text
 * @return true when the user has to sign in again
 */
function isAuthError(reason) {
    return /jwt|unauthori[sz]ed|invalid token/i.test(String(reason));
}

/**
 * @brief Starts the app.
 */
async function boot() {
    // Register first, so the offline page is ready even if this start fails.
    registerServiceWorker(window);
    const installer = createInstaller(window);
    const settings = createSettings();
    // The language first: the page's own texts are translated before the views add theirs.
    await initLanguage({ setting: settings.get().language, win: window });
    translatePage(document.body);
    const fullscreen = createFullscreen({ settings, doc: document });
    const model = createModel();
    const router = createRouter({ win: window });
    // Until signed in, the cncjs color mode is unknown; the device preference stands in.
    const colorMode = createColorMode({ settings, win: window });
    colorMode.apply();
    applyPositionColors(settings);

    // Where cncjs is: usually /, but the tablet may be mounted deeper or sit behind a proxy.
    const found = await findCncRoot({ pathname: window.location.pathname, search: window.location.search, saved: settings.get().cncRoot });
    if (found.save !== undefined) {
        settings.update({ cncRoot: found.save });
    }
    const { root } = found;
    document.getElementById('full-cncjs-link')?.setAttribute('href', root);
    await loadSocketIoClient(root);

    if (typeof window.io !== 'function') {
        showFatal(t('The cncjs server did not provide Socket.IO. Open this page from the cncjs server, e.g. http://cnc-pi:8000/tablet/.'));
        return;
    }

    const session = await signIn({ root });
    if (!session.ok) {
        if (session.status === 401) {
            // cncjs has user accounts enabled: sign in there, then come back.
            window.location.replace(loginUrl(window.location.pathname, root));
            return;
        }
        showFatal(t('Cannot reach the cncjs server. Check that cncjs is running, then reload this page.'));
        return;
    }

    colorMode.setSession({ token: session.token, root });
    colorMode.refreshFromCncjs();

    const connection = new CncConnection({ io: window.io, model, socketPath: cncUrl(root, '/socket.io') });
    mountHeader({ model, connection, fullscreen, settings });
    mountConnectPanel({ model, connection, settings });
    const confirm = createConfirm();
    const api = (path, options = {}) => apiRequest(path, { ...options, token: session.token, root });
    mountJogPanel({ model, connection, settings, confirm });
    mountFilesPanel({ model, connection, settings, router, confirm, api });
    const runPanel = mountRunPanel({ model, connection, confirm, settings });
    mountMdiPanel({ model, connection, settings, router, confirm, api, getProgramBounds: runPanel.getProgramBounds });
    const probeStore = createProbeStore({ api });
    const profilesUi = mountProbeProfiles({ store: probeStore, confirm, router, model });
    mountProbePanel({ model, connection, store: probeStore, profilesUi, confirm, router, settings });
    mountSpindleSheet({ model, connection, settings, confirm });

    // Keep the screen on while a job runs or is paused.
    const wakeLock = createWakeLock();
    model.subscribe(['workflow'], (workflow) => wakeLock.set(wantsScreenOn(workflow.state)));
    // The offline page: follows .cncrc connectionRecovery.offlineFallback unless this device says otherwise.
    // cncjs's setting is read now, while the server is up; it is needed when the server is gone.
    let cncjsOfflineFallback = null;
    const isControlled = () => Boolean(window.navigator.serviceWorker?.controller);
    const offline = { getCncjsValue: () => cncjsOfflineFallback, isControlled };
    mountSettingsPanel({ model, connection, settings, installer, offline, version: VERSION });
    readCncjsOfflineFallback(cncUrl(root, '/')).then((value) => {
        cncjsOfflineFallback = value;
        settings.update({}); // refresh the explanation in Settings
    });
    createOfflineFallback({
        model, settings, isControlled,
        getCncjsValue: () => cncjsOfflineFallback,
        reload: () => window.location.reload()
    });

    let previousStatus = model.get().connection.status;
    model.subscribe(['connection'], (conn) => {
        router.setOnline(conn.status === 'open' || conn.status === 'restoring');
        // After connecting from the connection page, go on to the machine.
        if (previousStatus === 'opening' && conn.status === 'open' && router.current().tab === 'connect') {
            window.location.hash = '#/jog';
        }
        previousStatus = conn.status;
    });
    model.subscribe(['server'], (server) => {
        if (server.status === 'error' && isAuthError(server.reason)) {
            window.location.replace(loginUrl(window.location.pathname, root));
        }
    });

    connection.connect(session.token);
}

boot();
