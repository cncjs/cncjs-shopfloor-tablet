import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidateRoots, normalizeRoot, readRootOverride, servesSocketIoClient, findCncRoot, cncUrl } from '../src/js/cnc-root.js';

/**
 * @brief Creates a fetch stand-in for a server that serves the Socket.IO client under some roots.
 * @param roots - the roots that serve it as JavaScript
 * @param htmlEverywhere - true: every other path answers 200 with an HTML page
 */
function serverAt(roots, htmlEverywhere = false) {
    const calls = [];
    const fn = async (url, init) => {
        calls.push([url, init?.method]);
        const js = roots.some((root) => url === root + 'socket.io/socket.io.js');
        const type = js ? 'application/javascript; charset=UTF-8' : 'text/html';
        return { ok: js || htmlEverywhere, status: js || htmlEverywhere ? 200 : 404, headers: { get: () => type } };
    };
    fn.calls = calls;
    return fn;
}

test('roots are normalized to a leading and a trailing slash', () => {
    assert.equal(normalizeRoot('cnc'), '/cnc/');
    assert.equal(normalizeRoot('/cnc'), '/cnc/');
    assert.equal(normalizeRoot('//a//b/'), '/a/b/');
    assert.equal(normalizeRoot(''), '/');
});

test('the candidates are the folders above the page, deepest first', () => {
    assert.deepEqual(candidateRoots('/tablet/'), ['/']);
    assert.deepEqual(candidateRoots('/tablet/index.html'), ['/']);
    assert.deepEqual(candidateRoots('/cnc/tablet/'), ['/cnc/', '/']);
    assert.deepEqual(candidateRoots('/a/b/tablet/'), ['/a/b/', '/a/', '/']);
    assert.deepEqual(candidateRoots('/'), ['/']);
});

test('?root= overrides, ?root=auto clears', () => {
    assert.equal(readRootOverride(''), null);
    assert.deepEqual(readRootOverride('?root=cnc'), { root: '/cnc/' });
    assert.deepEqual(readRootOverride('?mock=idle&root=/cnc/'), { root: '/cnc/' });
    assert.deepEqual(readRootOverride('?root=auto'), { clear: true });
    assert.deepEqual(readRootOverride('?root='), { clear: true });
});

test('a folder counts only when it serves the client as JavaScript', async () => {
    assert.equal(await servesSocketIoClient('/', serverAt(['/'])), true);
    assert.equal(await servesSocketIoClient('/ui/', serverAt(['/'], true)), false, 'an HTML page with a 200 is not it');
    assert.equal(await servesSocketIoClient('/', async () => { throw new Error('offline'); }), false);
    const fetchFn = serverAt(['/']);
    await servesSocketIoClient('/', fetchFn);
    assert.equal(fetchFn.calls[0][1], 'HEAD');
});

test('[ROOT-01] at /tablet/ cncjs is at the top, without asking', async () => {
    const fetchFn = serverAt([]);
    assert.deepEqual(await findCncRoot({ pathname: '/tablet/', search: '', fetchFn }), { root: '/', save: undefined });
    assert.equal(fetchFn.calls.length, 0);
});

test('[ROOT-02] a deeper mount finds cncjs at the top, even if other paths answer with HTML', async () => {
    const found = await findCncRoot({ pathname: '/ui/tablet/', search: '', fetchFn: serverAt(['/'], true) });
    assert.equal(found.root, '/');
});

test('[ROOT-03] behind a prefix, the deepest folder that serves the client wins', async () => {
    const fetchFn = serverAt(['/cnc/']);
    assert.equal((await findCncRoot({ pathname: '/cnc/tablet/', search: '', fetchFn })).root, '/cnc/');
    assert.deepEqual(fetchFn.calls.map(([url]) => url), ['/cnc/socket.io/socket.io.js']);
});

test('nothing answers: the top, as before', async () => {
    const found = await findCncRoot({ pathname: '/cnc/tablet/', search: '', fetchFn: async () => { throw new Error('offline'); } });
    assert.equal(found.root, '/');
});

test('[ROOT-05] an override is used and saved; a saved root is used until ?root=auto', async () => {
    const none = serverAt([]);
    assert.deepEqual(await findCncRoot({ pathname: '/tablet/', search: '?root=/cnc/', fetchFn: none }), { root: '/cnc/', save: '/cnc/' });
    assert.deepEqual(await findCncRoot({ pathname: '/x/tablet/', search: '', saved: '/cnc/', fetchFn: none }), { root: '/cnc/', save: undefined });
    assert.equal(none.calls.length, 0, 'a saved root needs no search');
    const found = await findCncRoot({ pathname: '/x/tablet/', search: '?root=auto', saved: '/cnc/', fetchFn: serverAt(['/x/']) });
    assert.deepEqual(found, { root: '/x/', save: '' });
});

test('cncjs paths are put below the root', () => {
    assert.equal(cncUrl('/', '/api/signin'), '/api/signin');
    assert.equal(cncUrl('/cnc/', '/api/signin'), '/cnc/api/signin');
    assert.equal(cncUrl('/cnc/', '/'), '/cnc/');
    assert.equal(cncUrl('/cnc/', '/socket.io'), '/cnc/socket.io');
});
