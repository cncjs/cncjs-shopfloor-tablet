/*
 * Tabs and layout.
 *
 * The URL hash names the tab, e.g. #/jog. The layout depends on the screen:
 *   phone   tabs jog, run, mdi, files (bottom bar) and settings (header)
 *   tablet  wide landscape screens; tabs machine, mdi, files, settings in
 *           the header, where machine shows the jog and run panels side by side
 * A tab of the other layout is mapped, so a link works on both. An unknown
 * tab (e.g. #/probe, which comes back with the probe wizard after the first
 * alpha) shows the first tab.
 *
 * While no machine is connected, every tab except settings shows the
 * connection page instead. #/connect has no tab of its own: it is where
 * Disconnect leads, and once connected it shows the first tab.
 */

export const PHONE_TABS = ['jog', 'run', 'mdi', 'files', 'settings', 'connect'];
export const TABLET_TABS = ['machine', 'mdi', 'files', 'settings', 'connect'];
// The height limit keeps large phones on their side (e.g. 932 x 430) in the phone layout.
export const TABLET_QUERY = '(min-width: 900px) and (min-height: 520px) and (orientation: landscape)';

/**
 * @brief Maps a requested tab to a tab that exists in the layout.
 * @param requested - tab name from the URL hash
 * @param layout - 'phone' or 'tablet'
 * @return the tab to show
 */
export function resolveTab(requested, layout) {
    if (layout === 'tablet') {
        if (requested === 'jog' || requested === 'run') {
            return 'machine';
        }
        return TABLET_TABS.includes(requested) ? requested : 'machine';
    }
    if (requested === 'machine') {
        return 'jog';
    }
    return PHONE_TABS.includes(requested) ? requested : 'jog';
}

/**
 * @brief Lists the panels to show for a tab.
 * @param tab - a tab returned by resolveTab()
 * @param layout - 'phone' or 'tablet'
 * @param online - whether a machine is connected
 * @return panel names
 */
export function panelsForTab(tab, layout, online) {
    if (!online && tab !== 'settings') {
        return ['connect'];
    }
    if (tab === 'connect') {
        return layout === 'tablet' ? ['jog', 'run'] : ['jog'];
    }
    if (layout === 'tablet' && tab === 'machine') {
        return ['jog', 'run'];
    }
    return [tab];
}

/**
 * @brief Reads the tab name from a URL hash such as '#/files'.
 * @param hash - the location hash
 * @return the tab name, or '' when there is none
 */
export function tabFromHash(hash) {
    return String(hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
}

/**
 * @brief Creates the router and shows the tab in the current URL.
 * @param options.win - the window
 * @return an object with setOnline(online), current() and subscribe(listener)
 */
export function createRouter({ win = globalThis.window } = {}) {
    const doc = win.document;
    const media = win.matchMedia(TABLET_QUERY);
    const listeners = new Set();
    let online = false;
    let state = { layout: 'phone', tab: 'jog', panels: [] };

    /**
     * @brief Shows the panels for the current hash, layout and connection state.
     */
    function render() {
        const layout = media.matches ? 'tablet' : 'phone';
        const tab = resolveTab(tabFromHash(win.location.hash), layout);
        const panels = panelsForTab(tab, layout, online);
        state = { layout, tab, panels };

        doc.body.dataset.layout = layout;
        doc.body.dataset.tab = panels.includes('connect') ? 'connect' : tab;
        for (const panel of doc.querySelectorAll('[data-panel]')) {
            panel.hidden = !panels.includes(panel.dataset.panel);
        }
        for (const link of doc.querySelectorAll('a[data-tab]')) {
            const current = resolveTab(link.dataset.tab, layout) === tab;
            if (current) {
                link.setAttribute('aria-current', 'page');
            } else {
                link.removeAttribute('aria-current');
            }
        }
        for (const listener of [...listeners]) {
            listener(state);
        }
    }

    win.addEventListener('hashchange', render);
    media.addEventListener('change', render);
    render();

    return {
        /**
         * @brief Switches between the connect panel and the normal tabs.
         * @param value - whether a machine is connected
         */
        setOnline(value) {
            if (online !== !!value) {
                online = !!value;
                render();
            }
        },

        /**
         * @brief Returns the current layout, tab and visible panels.
         * @return { layout, tab, panels }
         */
        current() {
            return state;
        },

        /**
         * @brief Registers a listener called after every render.
         * @param listener - called with { layout, tab, panels }
         * @return a function that removes the listener
         */
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }
    };
}
