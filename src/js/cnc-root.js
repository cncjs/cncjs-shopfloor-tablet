/*
 * Finding the cncjs server's root path.
 *
 * The tablet is a cncjs mount point, usually at /tablet/, and cncjs serves
 * its API and Socket.IO next to it at /api/ and /socket.io/. That is not
 * always the root of the address, though:
 * - the tablet can be mounted deeper, e.g. /ui/tablet/ (cncjs still at /);
 * - a reverse proxy can put cncjs under a prefix, e.g. /cnc/, so the tablet
 *   is at /cnc/tablet/ and the API at /cnc/api/;
 * - cncjs itself can run on a subpath, with the same result.
 *
 * So the page can't know where cncjs is from its own address alone. It tries
 * each folder above the page, deepest first, and takes the first one that
 * serves the Socket.IO client as JavaScript. The content type matters: a
 * server may answer any unknown path with an HTML page and a 200.
 *
 * A root given as ?root=/cnc/ in the address overrides the search, and is
 * kept on this device; ?root=auto goes back to searching.
 */

const CLIENT_PATH = 'socket.io/socket.io.js';

/**
 * @brief Makes a root path start and end with a slash.
 * @param path - e.g. 'cnc', '/cnc' or '/cnc/'
 * @return the path as '/cnc/', or '/' for an empty path
 */
export function normalizeRoot(path) {
    const inner = String(path || '').split('/').filter(Boolean).join('/');
    return inner ? `/${inner}/` : '/';
}

/**
 * @brief Lists the folders above a page, deepest first.
 * @param pathname - the page's path, e.g. '/cnc/tablet/' or '/cnc/tablet/index.html'
 * @return e.g. ['/cnc/', '/'] for '/cnc/tablet/'
 */
export function candidateRoots(pathname) {
    const folders = String(pathname || '/').split('/').filter(Boolean);
    // The last part is a file name unless the path ends with a slash.
    if (!String(pathname).endsWith('/')) {
        folders.pop();
    }
    const roots = [];
    // The page's own folder is the mount point, never the cncjs root.
    for (let depth = folders.length - 1; depth >= 0; depth--) {
        roots.push(normalizeRoot(folders.slice(0, depth).join('/')));
    }
    return roots.length ? roots : ['/'];
}

/**
 * @brief Reads a root override from the page's query string.
 * @param search - e.g. '?root=/cnc/'
 * @return { root } for ?root=<path>, { clear: true } for ?root=auto or an empty value, or null for none
 */
export function readRootOverride(search) {
    const params = new URLSearchParams(search || '');
    if (!params.has('root')) {
        return null;
    }
    const value = params.get('root').trim();
    return value === '' || value === 'auto' ? { clear: true } : { root: normalizeRoot(value) };
}

/**
 * @brief Checks whether a folder is the cncjs root, by asking it for the Socket.IO client.
 * @param root - the folder, e.g. '/cnc/'
 * @param fetchFn - fetch implementation, for tests
 * @return {Promise} resolving to true when the folder serves the client as JavaScript
 */
export async function servesSocketIoClient(root, fetchFn = globalThis.fetch) {
    try {
        // HEAD: the headers say enough, and the client is loaded properly afterwards.
        const res = await fetchFn(root + CLIENT_PATH, { method: 'HEAD', cache: 'no-store' });
        return res.ok && /javascript/i.test(res.headers.get('content-type') || '');
    } catch {
        return false;
    }
}

/**
 * @brief Finds the cncjs root for this page.
 * @param options.pathname - the page's path
 * @param options.search - the page's query string
 * @param options.saved - the root saved on this device, or '' for none
 * @param options.fetchFn - fetch implementation, for tests
 * @return {Promise} resolving to { root, save } - save is the value to keep on this device
 *         ('' to keep none), or undefined when nothing changes
 */
export async function findCncRoot({ pathname, search, saved = '', fetchFn = globalThis.fetch }) {
    const override = readRootOverride(search);
    if (override?.root) {
        return { root: override.root, save: override.root };
    }
    const save = override?.clear && saved ? '' : undefined;
    if (saved && !override?.clear) {
        return { root: normalizeRoot(saved), save };
    }
    const candidates = candidateRoots(pathname);
    if (candidates.length === 1) {
        // The usual /tablet/: cncjs can only be at the top, so there is nothing to ask.
        return { root: candidates[0], save };
    }
    for (const root of candidates) {
        if (await servesSocketIoClient(root, fetchFn)) {
            return { root, save };
        }
    }
    // Nothing answered (e.g. the server is down): cncjs's usual place.
    return { root: '/', save };
}

/**
 * @brief Turns a cncjs path into one under the root.
 * @param root - the cncjs root, e.g. '/cnc/'
 * @param path - a path as cncjs serves it at the top, e.g. '/api/signin' or '/'
 * @return e.g. '/cnc/api/signin'
 */
export function cncUrl(root, path) {
    return normalizeRoot(root) + String(path || '').replace(/^\/+/, '');
}

/**
 * @brief Loads the Socket.IO client that cncjs serves under the root.
 * @param root - the cncjs root
 * @param doc - the document, for tests
 * @return {Promise} resolving when the script has loaded or failed; check for window.io afterwards
 */
export function loadSocketIoClient(root, doc = globalThis.document) {
    return new Promise((resolve) => {
        const script = doc.createElement('script');
        script.src = cncUrl(root, CLIENT_PATH);
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        doc.head.appendChild(script);
    });
}
