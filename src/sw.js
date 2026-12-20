/*
 * Service worker for the shopfloor tablet.
 *
 * It exists so the app can be installed, and to show an offline page when
 * the cncjs server cannot be reached (e.g. the cabinet's master switch is
 * off). It does not cache the app itself: every app file comes from the
 * server, so an update is picked up with a normal reload and an installed
 * app never runs stale files.
 *
 * Its scope is the folder it is served from (e.g. /tablet/), so it does not
 * touch the cncjs app at / or its service worker, and everything it stores is
 * named after that scope.
 */

/* eslint-env serviceworker */

const SCOPE = self.registration.scope;
const CACHE_PREFIX = `cncjs-shopfloor-tablet:${SCOPE}:`;
const CACHE = `${CACHE_PREFIX}v1`;
const OFFLINE_URL = new URL('./offline.html', SCOPE).href;
const OFFLINE_IMAGE_URL = new URL('./images/icon-192.png', SCOPE).href;
const FETCH_TIMEOUT = 5000;

/**
 * @brief Rejects a promise that does not settle in time.
 * @param promise - the promise to wait for
 * @param ms - the time limit in milliseconds
 * @return a promise that settles like the given one, or rejects after ms
 */
function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), ms);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (err) => {
                clearTimeout(timer);
                reject(err);
            }
        );
    });
}

/**
 * @brief Reads a response from this worker's own cache.
 * @param url - the URL to look up
 * @return a promise resolving to the cached response, or undefined
 */
function fromOwnCache(url) {
    return caches.open(CACHE).then((cache) => cache.match(url));
}

/**
 * @brief Tells whether a request opens a page of this app.
 * @param request - the fetch request
 * @return true for GET navigations inside the scope
 */
function isAppNavigation(request) {
    return request.method === 'GET' && request.mode === 'navigate' && request.url.startsWith(SCOPE);
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE)
            .then((cache) => cache.addAll([OFFLINE_URL, OFFLINE_IMAGE_URL].map((url) => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys
                    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
                    .map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;

    if (isAppNavigation(request)) {
        // Only 502-504 (a proxy such as Caddy in front of a stopped cncjs) and
        // network failures mean the server is down; any other answer is shown.
        event.respondWith(
            withTimeout(fetch(request), FETCH_TIMEOUT)
                .then((res) => ((res.status >= 502 && res.status <= 504) ? fromOwnCache(OFFLINE_URL) : res))
                .catch(() => fromOwnCache(OFFLINE_URL))
        );
        return;
    }

    if (request.url === OFFLINE_IMAGE_URL) {
        // The offline page's image must work without the server.
        event.respondWith(fromOwnCache(OFFLINE_IMAGE_URL).then((res) => res || fetch(request)));
    }
    // Everything else (app files, Socket.IO, the cncjs API) goes to the network untouched.
});
