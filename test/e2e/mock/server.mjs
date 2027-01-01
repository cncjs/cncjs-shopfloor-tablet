/*
 * A mock cncjs server for the end-to-end tests.
 *
 * It serves the tablet from src/ at /tablet/, the fake Socket.IO client in
 * this folder at /socket.io/socket.io.js, and the parts of the cncjs REST API
 * the tablet uses. The tablet can be mounted elsewhere (mount), and the whole
 * server put behind a prefix like a reverse proxy would (prefix). The machine itself is simulated in the fake client
 * (socket.io.js), so each page has its own machine; its scenario is chosen
 * with query parameters, e.g. /tablet/?mock=alarm (see socket.io.js).
 *
 * The watch folder is a copy of fixtures/watch in a temporary folder, so
 * uploads don't change the repository.
 *
 * Run it by hand to look at the tablet without a machine:
 *   node test/e2e/mock/server.mjs [port] [prefix]     (default 8765, no prefix)
 * then open http://127.0.0.1:8765/tablet/ (with a prefix /cnc: /cnc/tablet/)
 */

import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '..', '..', '..', 'src');
const FIXTURES = resolve(HERE, '..', 'fixtures', 'watch');

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.wav': 'audio/wav',
    '.ico': 'image/x-icon'
};

const MACROS = [
    { id: 'm1', name: 'Probe Z', content: 'G91\nG38.2 Z-20 F100\nG0 Z2\nG38.2 Z-5 F25\nG10 L20 P1 Z[19.0]\nG0 Z5\nG90' },
    { id: 'm2', name: 'Park at rear', content: 'G53 G0 Z-5\nG53 G0 X-10 Y-10' },
    { id: 'm3', name: 'Go to job center', content: 'G0 X[(xmin+xmax)/2] Y[(ymin+ymax)/2]' },
    { id: 'm4', name: 'Vacuum on', content: 'M8' }
];

/**
 * @brief Starts a mock cncjs server.
 * @param options.port - port to listen on; 0 picks a free one
 * @param options.listDelay - ms before an upload shows in listings, like cncjs's watcher (default 3000)
 * @param options.colorMode - what /api/state?key=colorMode answers ('system', 'light', 'dark')
 * @param options.watchConfigured - false makes /api/watch/status say there is no watch folder
 * @param options.state - initial cncjs state store, e.g. { probe: { version: 1, profiles: [...] } }
 * @param options.offlineFallback - when set, the start page / carries this connectionRecovery setting
 * @param options.mount - where the tablet is mounted, '/tablet/' by default
 * @param options.prefix - a path prefix in front of everything, like a reverse proxy, e.g. '/cnc'; '' for none
 * @param options.htmlFallback - true: unknown paths answer 200 with an HTML page instead of 404
 * @return {Promise} resolving to { url, tabletUrl, port, watchDir, close }
 */
export async function startMockServer({
    port = 0, listDelay = 3000, colorMode = 'system', watchConfigured = true, offlineFallback, state: initialState = {},
    mount = '/tablet/', prefix = '', htmlFallback = false
} = {}) {
    const watchDir = mkdtempSync(join(tmpdir(), 'tablet-watch-'));
    cpSync(FIXTURES, watchDir, { recursive: true });
    const uploadedAt = new Map();
    const state = new Map(Object.entries(structuredClone(initialState)));

    function listing(rel) {
        const base = inside(watchDir, rel);
        if (!base || !existsSync(base)) {
            return []; // cncjs lists a missing folder as empty
        }
        return readdirSync(base).sort().filter((name) => {
            // Like cncjs's file watcher: a new upload is listed only after a while.
            return !(rel === '' && Date.now() - (uploadedAt.get(name) || 0) < listDelay);
        }).map((name) => {
            const st = statSync(join(base, name));
            return { name, type: st.isDirectory() ? 'd' : 'f', size: st.size, mtime: st.mtime.toISOString() };
        });
    }

    const server = createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        // Behind a prefix, only paths under it reach cncjs, without the prefix.
        if (prefix && !(url.pathname + '/').startsWith(prefix + '/')) {
            return notFound(res);
        }
        const path = url.pathname.slice(prefix.length) || '/';
        const body = await readBody(req);
        const json = (obj, code = 200) => {
            res.writeHead(code, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(obj));
        };

        try {
            if (path === '/api/signin' && req.method === 'POST') {
                return json({ enabled: false, token: 'mock-token', name: '' });
            }
            if (path === '/api/state') {
                const key = url.searchParams.get('key');
                if (req.method === 'POST') {
                    state.set(key, JSON.parse(body.toString() || 'null'));
                    return json({ err: false });
                }
                if (key === 'colorMode') {
                    return json(colorMode);
                }
                return state.has(key) ? json(state.get(key)) : json({ msg: 'Not found' }, 404);
            }
            if (path === '/api/macros') {
                return json({ records: MACROS });
            }
            if (path === '/api/watch/status') {
                return json({ configured: watchConfigured });
            }
            if (path === '/api/watch/files' && req.method === 'POST') {
                const rel = JSON.parse(body.toString() || '{}').path || '';
                return json({ path: rel, files: listing(rel) });
            }
            if (path === '/api/watch/file' && req.method === 'GET') {
                const file = inside(watchDir, url.searchParams.get('file') || '');
                return file && existsSync(file) ? json({ file: url.searchParams.get('file'), data: readFileSync(file, 'utf8') })
                    : json({ msg: 'Not found' }, 404);
            }
            if (path === '/api/watch/file' && req.method === 'PUT') {
                const name = basename(url.searchParams.get('file') || '');
                if (name.includes('fail')) {
                    return json({ msg: 'Failed writing file' }, 500);
                }
                writeFileSync(join(watchDir, name), body);
                uploadedAt.set(name, Date.now());
                return json({ file: name });
            }
            if (path === '/socket.io/socket.io.js') {
                return sendFile(res, join(HERE, 'socket.io.js'));
            }
            if (path + '/' === mount) {
                res.writeHead(301, { Location: prefix + mount });
                return res.end();
            }
            if (path.startsWith(mount)) {
                const file = inside(SRC, decodeURIComponent(path.slice(mount.length)) || 'index.html');
                return file && existsSync(file) && statSync(file).isFile() ? sendFile(res, file) : notFound(res);
            }
            if (path === '/') {
                // The full cncjs UI's start page; it carries connectionRecovery when .cncrc sets it.
                const cfg = offlineFallback === undefined ? '' : JSON.stringify({ connectionRecovery: { offlineFallback } });
                const script = cfg ? `<script id="cncjs-config" type="application/json">${cfg}</script>` : '';
                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end(`<!DOCTYPE html><html><head>${script}</head><body>cncjs</body></html>`);
            }
            if (htmlFallback) {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                return res.end('<!DOCTYPE html><html><body>cncjs</body></html>');
            }
            return notFound(res);
        } catch (err) {
            return json({ msg: String(err) }, 500);
        }
    });

    await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
    const actual = server.address().port;
    return {
        url: `http://127.0.0.1:${actual}`,
        tabletUrl: `http://127.0.0.1:${actual}${prefix}${mount}`,
        port: actual,
        watchDir,
        close: () => new Promise((ok) => {
            server.closeAllConnections?.();
            server.close(() => {
                rmSync(watchDir, { recursive: true, force: true });
                ok();
            });
        })
    };
}

/**
 * @brief Resolves a relative path inside a folder.
 * @return the absolute path, or null when it would leave the folder
 */
function inside(root, rel) {
    const full = normalize(join(root, rel));
    return full === root || full.startsWith(root + '/') ? full : null;
}

function readBody(req) {
    return new Promise((ok, fail) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => ok(Buffer.concat(chunks)));
        req.on('error', fail);
    });
}

function sendFile(res, file) {
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(readFileSync(file));
}

function notFound(res) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const server = await startMockServer({ port: Number(process.argv[2] || 8765), prefix: process.argv[3] || '' });
    console.log(`Mock cncjs at ${server.tabletUrl}  (watch folder: ${server.watchDir})`);
    const stop = () => server.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
}
