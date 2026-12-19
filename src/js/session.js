/*
 * Signing in to the cncjs server.
 *
 * The full cncjs UI keeps its session token in localStorage under the key
 * "cnc" (state.session.token). This page is served from the same origin, so
 * it can reuse that token. When cncjs has no user accounts enabled, the
 * server hands out a token to anyone, so no login is needed. When accounts
 * are enabled and there is no valid token, the user signs in on the cncjs
 * login page, which sends them back here afterwards.
 */

const STORE_KEY = 'cnc';

/**
 * @brief Reads the session token that the full cncjs UI stored in localStorage.
 * @param storage - a Storage object, localStorage by default
 * @return the token, or '' when there is none or the stored data cannot be read
 */
export function readStoredToken(storage = globalThis.localStorage) {
    try {
        const data = JSON.parse(storage?.getItem(STORE_KEY) || '{}');
        const token = data?.state?.session?.token;
        return typeof token === 'string' ? token : '';
    } catch {
        return '';
    }
}

/**
 * @brief Signs in to the cncjs server, presenting a stored token if there is one.
 * @param options.token - token to present; read from localStorage when omitted
 * @param options.fetchFn - fetch implementation, for tests
 * @return {Promise} resolving to { ok: true, token, accountsEnabled } or { ok: false, status }
 */
export async function signIn({ token = readStoredToken(), fetchFn = globalThis.fetch } = {}) {
    let res;
    try {
        res = await fetchFn('/api/signin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
        });
    } catch (err) {
        return { ok: false, status: 0, error: err };
    }
    if (!res.ok) {
        return { ok: false, status: res.status };
    }
    const body = await res.json();
    return { ok: true, token: body.token, accountsEnabled: !!body.enabled };
}

/**
 * @brief Builds the URL of the cncjs login page that returns to this page after sign-in.
 * @param path - the path to come back to, the current page by default
 * @return the login URL
 */
export function loginUrl(path = globalThis.location?.pathname || '/') {
    return '/?continue=' + encodeURIComponent(path);
}

/**
 * @brief Sends an authenticated GET request to the cncjs REST API.
 * @param path - API path, e.g. '/api/state?key=colorMode'
 * @param token - session token
 * @param fetchFn - fetch implementation, for tests
 * @return {Promise} resolving to the parsed JSON body
 * @throws when the server answers with an error status
 */
export async function apiGet(path, token, fetchFn = globalThis.fetch) {
    const res = await fetchFn(path, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) {
        throw new Error(`GET ${path} failed: ${res.status}`);
    }
    return res.json();
}
