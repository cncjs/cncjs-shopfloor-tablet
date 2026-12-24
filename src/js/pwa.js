/*
 * Installing the app (PWA).
 *
 * Browsers register service workers and offer installation only on HTTPS
 * (or localhost). On a plain http://host:8000 address the app still works in
 * the browser; Settings explains why it cannot be installed there.
 */

import { t } from './i18n.js';

/**
 * @brief Registers the service worker that makes the app installable and shows the offline page.
 * @param win - the window
 * @return 'registered', 'insecure' (not HTTPS) or 'unsupported'
 */
export function registerServiceWorker(win = globalThis.window) {
    if (!win.isSecureContext) {
        return 'insecure';
    }
    if (!('serviceWorker' in win.navigator)) {
        return 'unsupported';
    }
    win.navigator.serviceWorker.register('./sw.js').catch(() => {
        // The app works without it; it only cannot be installed or show the offline page.
    });
    return 'registered';
}

/**
 * @brief Works out what Settings says about installing.
 * @param state.installed - running as an installed app
 * @param state.available - the browser offers an install prompt
 * @param state.secure - the page was opened over HTTPS or on localhost
 * @return { text, canPrompt }
 */
export function describeInstall({ installed, available, secure }) {
    if (installed) {
        return { text: t('Installed. This is the app.'), canPrompt: false };
    }
    if (!secure) {
        return { text: t('Open this page over HTTPS to install it, e.g. through a reverse proxy such as Caddy.'), canPrompt: false };
    }
    if (available) {
        return { text: t('Adds this page to the home screen and opens it full screen, like an app.'), canPrompt: true };
    }
    return { text: t('Use the browser menu: Install app, or Add to Home screen.'), canPrompt: false };
}

/**
 * @brief Tracks whether the app can be installed and shows the install prompt.
 * @param win - the window
 * @return an object with get(), prompt() and subscribe(listener)
 */
export function createInstaller(win = globalThis.window) {
    const listeners = new Set();
    const displayQuery = '(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)';
    let deferredPrompt = null;
    let state = {
        installed: !!win.matchMedia?.(displayQuery).matches,
        available: false,
        secure: !!win.isSecureContext
    };

    /**
     * @brief Changes the state and notifies listeners.
     * @param fields - state fields to change
     */
    function update(fields) {
        state = { ...state, ...fields };
        for (const listener of [...listeners]) {
            listener(state);
        }
    }

    // Chromium browsers fire this when the app can be installed; keep the event to show the prompt later.
    win.addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        deferredPrompt = event;
        update({ available: true });
    });
    win.addEventListener('appinstalled', () => {
        deferredPrompt = null;
        update({ available: false, installed: true });
    });

    return {
        /**
         * @brief Returns the install state.
         * @return { installed, available, secure }
         */
        get() {
            return state;
        },

        /**
         * @brief Shows the browser's install prompt, if it offered one.
         * @return {Promise} resolving when the user has answered
         */
        async prompt() {
            if (!deferredPrompt) {
                return;
            }
            const event = deferredPrompt;
            deferredPrompt = null;
            event.prompt();
            await event.userChoice.catch(() => null);
            update({ available: false });
        },

        /**
         * @brief Registers a listener called with the state after every change.
         * @param listener - the function to call
         * @return a function that removes the listener
         */
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }
    };
}
