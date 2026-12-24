/*
 * Switching to the offline page when the cncjs server stays unreachable.
 *
 * This follows cncjs's own opt-in offline fallback (cncjs 1.14.2,
 * src/app/lib/server-watch.js, cncjs#1062): while the Socket.IO connection is
 * down, the page probes the server over HTTP, one request at a time. After
 * 30 seconds of continuous failure (no successful probe in between) it
 * reloads. Our service worker then cannot reach the server and serves
 * offline.html, which waits for the server and comes back by itself.
 *
 * Whether to do this is a per-device setting: like cncjs (its .cncrc key
 * connectionRecovery.offlineFallback, read from the cncjs start page), always,
 * or never. cncjs's default is off, so a missing or unreadable value means off.
 */

import { t } from './i18n.js';

export const PROBE_TIMEOUT = 5000;
export const RETRY_DELAY = 3000; // between probes while the server looks unreachable
export const IDLE_DELAY = 10000; // between probes while HTTP is fine
export const RECOVERY_DELAY = 30; // seconds of continuous failure before the offline page

/**
 * @brief Probes the server over HTTP.
 *
 * A network error, a timeout, or a 502–504 from a proxy in front of cncjs
 * (e.g. Caddy) count as unreachable; any other answer means the server is up.
 *
 * @param url - what to ask for; the app page itself by default
 * @param fetchFn - fetch implementation, for tests
 * @return a promise of true (reachable) or false
 */
export function probeServer(url = `${globalThis.location.pathname}${globalThis.location.search}`, fetchFn = globalThis.fetch) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT);
    return fetchFn(url, { method: 'HEAD', cache: 'no-store', signal: controller.signal }).then(
        (res) => {
            clearTimeout(timer);
            return !(res.status >= 502 && res.status <= 504);
        },
        () => {
            clearTimeout(timer);
            return false;
        }
    );
}

/**
 * @brief Watches the server and calls onUnreachable once it has been unreachable for 30 seconds.
 *
 * One probe at a time; a successful probe resets the clock. The check runs when
 * a probe settles, so the actual wait can be a few seconds longer.
 *
 * @param options.probe - () => Promise<boolean>
 * @param options.onUnreachable - called once, then the watch stops
 * @param options.now - clock, for tests
 * @param options.setTimer - setTimeout, for tests
 * @param options.clearTimer - clearTimeout, for tests
 * @return a function that stops the watch
 */
export function watchServer({
    probe = () => probeServer(),
    onUnreachable,
    now = () => Date.now(),
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id)
}) {
    const limit = RECOVERY_DELAY * 1000;
    let timer = null;
    let unreachableSince = null;
    let stopped = false;

    const tick = () => {
        probe().then((reachable) => {
            if (stopped) {
                return;
            }
            if (reachable) {
                unreachableSince = null;
            } else if (unreachableSince === null) {
                unreachableSince = now();
            }
            if (unreachableSince !== null && now() - unreachableSince >= limit) {
                stopped = true;
                onUnreachable();
                return;
            }
            timer = setTimer(tick, reachable ? IDLE_DELAY : RETRY_DELAY);
        });
    };

    timer = setTimer(tick, RETRY_DELAY);
    return () => {
        stopped = true;
        clearTimer(timer);
    };
}

/**
 * @brief Reads cncjs's offline fallback setting from its start page.
 *
 * cncjs 1.14.2 and later put part of .cncrc into the page as
 * <script id="cncjs-config" type="application/json">. Older versions have no
 * such block.
 *
 * @param html - the cncjs start page
 * @return true or false from .cncrc, or null when the page does not say
 */
export function parseCncjsOfflineFallback(html) {
    const match = /<script[^>]*\bid=["']cncjs-config["'][^>]*>([\s\S]*?)<\/script>/i.exec(String(html || ''));
    if (!match) {
        return null;
    }
    try {
        const value = JSON.parse(match[1])?.connectionRecovery?.offlineFallback;
        return typeof value === 'boolean' ? value : null;
    } catch {
        return null;
    }
}

/**
 * @brief Fetches the cncjs start page and reads its offline fallback setting.
 * @param url - the cncjs start page, '/' by default
 * @param fetchFn - fetch implementation, for tests
 * @return a promise of true, false, or null when it cannot be read
 */
export async function readCncjsOfflineFallback(url = '/', fetchFn = globalThis.fetch) {
    try {
        const res = await fetchFn(url, { cache: 'no-store' });
        return res.ok ? parseCncjsOfflineFallback(await res.text()) : null;
    } catch {
        return null;
    }
}

/**
 * @brief Decides whether to switch to the offline page.
 * @param setting - 'cncjs' (follow .cncrc), 'on' or 'off'
 * @param cncjsValue - what cncjs says: true, false or null (unknown)
 * @return true to switch
 */
export function resolveOfflineFallback(setting, cncjsValue) {
    if (setting === 'on') {
        return true;
    }
    if (setting === 'off') {
        return false;
    }
    return cncjsValue === true;
}

/**
 * @brief Explains the current choice for the Settings page.
 * @param options.setting - 'cncjs', 'on' or 'off'
 * @param options.cncjsValue - true, false or null
 * @param options.controlled - whether the app's service worker controls the page
 * @return the text
 */
export function describeOfflineFallback({ setting, cncjsValue, controlled }) {
    const needsWorker = controlled ? '' : ` ${t('Not on this device yet: the offline page needs the app\'s service worker (HTTPS, or installed as an app).')}`;
    if (setting === 'on') {
        return t('After {{seconds}} s without the server, show the offline page; it returns by itself when cncjs is back.', { seconds: RECOVERY_DELAY }) + needsWorker;
    }
    if (setting === 'off') {
        return t('Keep this page open and keep reconnecting, however long the server is gone.');
    }
    if (cncjsValue === true) {
        return t('cncjs is set to show the offline page after {{seconds}} s without the server (connectionRecovery.offlineFallback in .cncrc).', { seconds: RECOVERY_DELAY }) + needsWorker;
    }
    if (cncjsValue === false) {
        return t('cncjs keeps the page open (connectionRecovery.offlineFallback is off in .cncrc), so this page does too.');
    }
    return t('Could not read the cncjs setting (needs cncjs 1.14.2 or later), so this page stays open.');
}

/**
 * @brief Starts and stops the watch as the Socket.IO connection drops and returns.
 *
 * The watch runs only while the server connection is down after having been
 * up, and only when the choice resolves to on and a service worker controls
 * the page (without one, reloading would show the browser's error page).
 *
 * @param options.model - the machine model (server slice)
 * @param options.settings - the settings store (offlineFallback)
 * @param options.getCncjsValue - () => true | false | null, cncjs's setting as read at start
 * @param options.isControlled - () => boolean, whether a service worker controls the page
 * @param options.reload - reloads the page
 * @param options.watch - watchServer, for tests
 * @return a function that stops everything
 */
export function createOfflineFallback({ model, settings, getCncjsValue, isControlled, reload, watch = watchServer }) {
    let wasConnected = false;
    let stop = null;

    const update = () => {
        const { status } = model.get().server;
        if (status === 'connected') {
            wasConnected = true;
        }
        const enabled = resolveOfflineFallback(settings.get().offlineFallback, getCncjsValue());
        const shouldWatch = wasConnected && status !== 'connected' && enabled && isControlled();
        if (shouldWatch && !stop) {
            stop = watch({
                onUnreachable: () => {
                    stop = null;
                    if (isControlled()) {
                        reload();
                    }
                }
            });
        } else if (!shouldWatch && stop) {
            stop();
            stop = null;
        }
    };

    const offModel = model.subscribe(['server'], update);
    const offSettings = settings.subscribe(update);
    update();
    return () => {
        offModel?.();
        offSettings?.();
        stop?.();
        stop = null;
    };
}
