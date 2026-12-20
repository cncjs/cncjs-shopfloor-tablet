/*
 * Full screen mode, per device.
 *
 * Browsers only allow full screen in response to a tap or click, so the
 * setting cannot switch it on by itself when the page loads. Instead, while
 * the setting is on and the page is not full screen (after loading, or after
 * the system left full screen, e.g. when switching apps), the next tap
 * anywhere switches it back on.
 */

/**
 * @brief Creates the full screen controller.
 * @param options.settings - the settings store; uses settings.fullscreen
 * @param options.doc - the document
 * @return an object with supported, isActive(), setEnabled(enabled) and subscribe(listener)
 */
export function createFullscreen({ settings, doc = globalThis.document }) {
    const supported = !!(doc.fullscreenEnabled && doc.documentElement?.requestFullscreen);
    const listeners = new Set();
    let armed = false;

    /**
     * @brief Tells whether the page is in full screen right now.
     * @return true when full screen
     */
    function isActive() {
        return !!doc.fullscreenElement;
    }

    /**
     * @brief Asks the browser for full screen; must run inside a tap or click.
     */
    function enter() {
        if (!isActive()) {
            doc.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
                // Refused (e.g. not from a tap): the next tap tries again.
                arm();
            });
        }
    }

    /**
     * @brief Handles the first tap after arming: enters full screen if still wanted.
     * @param event - the pointerdown event; taps on the full screen switch itself are skipped,
     *                so switching the setting off does not first enter full screen
     */
    function onFirstTap(event) {
        armed = false;
        if (event?.target?.closest?.('[data-fullscreen-switch]')) {
            arm();
            return;
        }
        if (settings.get().fullscreen) {
            enter();
        }
    }

    /**
     * @brief Waits for the next tap to enter full screen, if the setting is on and the page is not full screen.
     */
    function arm() {
        if (!supported || armed || !settings.get().fullscreen || isActive()) {
            return;
        }
        armed = true;
        doc.addEventListener('pointerdown', onFirstTap, { once: true, capture: true });
    }

    /**
     * @brief Notifies listeners about a change of the full screen state.
     */
    function notify() {
        for (const listener of [...listeners]) {
            listener(isActive());
        }
    }

    doc.addEventListener('fullscreenchange', () => {
        notify();
        arm();
    });
    arm();

    return {
        supported,
        isActive,

        /**
         * @brief Switches the setting; called from the toggle, so it may enter or leave full screen at once.
         * @param enabled - whether full screen is wanted on this device
         */
        setEnabled(enabled) {
            settings.update({ fullscreen: !!enabled });
            if (!supported) {
                return;
            }
            if (enabled) {
                enter();
            } else {
                if (armed) {
                    doc.removeEventListener('pointerdown', onFirstTap, { capture: true });
                    armed = false;
                }
                if (isActive()) {
                    doc.exitFullscreen().catch(() => {});
                }
            }
        },

        /**
         * @brief Registers a listener called with true or false when full screen starts or ends.
         * @param listener - the function to call
         * @return a function that removes the listener
         */
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }
    };
}
