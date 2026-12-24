/*
 * Keeps the screen on while a job runs or is paused, so the tablet doesn't
 * go dark (and drop its connection) in the middle of a job.
 *
 * Uses the Screen Wake Lock API. The browser releases the lock when the page
 * is hidden (another app, screen off by the button), so it is asked for
 * again when the page becomes visible. Needs a secure page (HTTPS or
 * localhost); elsewhere it does nothing, and the screen follows the
 * device's own timeout.
 */

/**
 * @brief Tells whether the screen should stay on.
 * @param workflow - 'idle', 'running' or 'paused'
 * @return true during a job
 */
export function wantsScreenOn(workflow) {
    return workflow === 'running' || workflow === 'paused';
}

/**
 * @brief Creates the wake lock controller.
 * @param options.nav - the navigator (navigator.wakeLock)
 * @param options.doc - the document (visibility)
 * @return { supported, set(wanted), held() }
 */
export function createWakeLock({ nav = globalThis.navigator, doc = globalThis.document } = {}) {
    const supported = typeof nav?.wakeLock?.request === 'function';
    let wanted = false;
    let sentinel = null;
    let pending = false;

    /**
     * @brief Asks for the lock if it is wanted, visible and not held.
     */
    async function acquire() {
        if (!supported || !wanted || sentinel || pending || doc?.visibilityState === 'hidden') {
            return;
        }
        pending = true;
        try {
            const lock = await nav.wakeLock.request('screen');
            if (wanted) {
                sentinel = lock;
                lock.addEventListener?.('release', () => {
                    if (sentinel === lock) {
                        sentinel = null;
                    }
                });
            } else {
                lock.release().catch(() => {});
            }
        } catch {
            // Refused (battery saver, not a secure page): the screen follows its timeout.
        } finally {
            pending = false;
        }
    }

    /**
     * @brief Gives the lock back.
     */
    function release() {
        const lock = sentinel;
        sentinel = null;
        lock?.release().catch(() => {});
    }

    doc?.addEventListener?.('visibilitychange', () => {
        if (doc.visibilityState === 'visible') {
            acquire();
        }
    });

    return {
        supported,

        /**
         * @brief Says whether the screen should stay on now.
         * @param value - true to keep it on
         */
        set(value) {
            wanted = !!value;
            if (wanted) {
                return acquire();
            }
            release();
            return Promise.resolve();
        },

        /** @return true while the lock is held */
        held: () => sentinel !== null,
    };
}
