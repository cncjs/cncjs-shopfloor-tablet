import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readStoredToken, signIn, loginUrl, apiGet } from '../src/js/session.js';

/**
 * @brief Creates a minimal Storage stand-in holding one value under "cnc".
 * @param value - the raw string to return, or null
 */
function storageWith(value) {
    return { getItem: (key) => (key === 'cnc' ? value : null) };
}

/**
 * @brief Creates a fetch stand-in that records requests and returns a fixed response.
 * @param status - HTTP status to answer with
 * @param body - JSON body to answer with
 */
function fakeFetch(status, body) {
    const calls = [];
    const fn = async (url, init) => {
        calls.push([url, init]);
        return { ok: status >= 200 && status < 300, status, json: async () => body };
    };
    fn.calls = calls;
    return fn;
}

test('readStoredToken finds the token the cncjs UI stored', () => {
    const stored = JSON.stringify({ version: '1.14.3', state: { session: { token: 'abc' } } });
    assert.equal(readStoredToken(storageWith(stored)), 'abc');
});

test('readStoredToken returns empty for missing or broken data', () => {
    assert.equal(readStoredToken(storageWith(null)), '');
    assert.equal(readStoredToken(storageWith('{not json')), '');
    assert.equal(readStoredToken(storageWith('{"state":{}}')), '');
    assert.equal(readStoredToken(undefined), '');
});

test('signIn posts the token and returns the new one', async () => {
    const fetchFn = fakeFetch(200, { enabled: false, token: 'fresh', name: '' });
    const result = await signIn({ token: 'old', fetchFn });
    assert.deepEqual(result, { ok: true, token: 'fresh', accountsEnabled: false });
    const [url, init] = fetchFn.calls[0];
    assert.equal(url, '/api/signin');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { token: 'old' });
});

test('signIn reports a rejected token', async () => {
    const result = await signIn({ token: 'bad', fetchFn: fakeFetch(401, { msg: 'Authentication failed' }) });
    assert.deepEqual(result, { ok: false, status: 401 });
});

test('signIn reports an unreachable server', async () => {
    const result = await signIn({ token: '', fetchFn: async () => { throw new Error('offline'); } });
    assert.equal(result.ok, false);
    assert.equal(result.status, 0);
});

test('loginUrl returns to the given path', () => {
    assert.equal(loginUrl('/tablet/'), '/?continue=%2Ftablet%2F');
});

test('apiGet sends the bearer token and throws on errors', async () => {
    const ok = fakeFetch(200, 'dark');
    assert.equal(await apiGet('/api/state?key=colorMode', { token: 'tok', fetchFn: ok }), 'dark');
    assert.equal(ok.calls[0][0], '/api/state?key=colorMode');
    assert.equal(ok.calls[0][1].headers.Authorization, 'Bearer tok');

    await assert.rejects(apiGet('/api/state?key=x', { token: 'tok', fetchFn: fakeFetch(404, {}) }), /404/);
});

test('[ROOT-03] under a cncjs root, sign-in, login and API calls go below it', async () => {
    const fetchFn = fakeFetch(200, { enabled: false, token: 'fresh' });
    await signIn({ token: 'old', root: '/cnc/', fetchFn });
    assert.equal(fetchFn.calls[0][0], '/cnc/api/signin');
    assert.equal(loginUrl('/cnc/tablet/', '/cnc/'), '/cnc/?continue=%2Fcnc%2Ftablet%2F');
    const get = fakeFetch(200, 'dark');
    await apiGet('/api/state?key=colorMode', { token: 't', root: '/cnc/', fetchFn: get });
    assert.equal(get.calls[0][0], '/cnc/api/state?key=colorMode');
    const { apiRequest } = await import('../src/js/session.js');
    const req = fakeFetch(200, {});
    await apiRequest('/api/watch/files', { token: 't', root: '/cnc/', method: 'POST', json: {}, fetchFn: req });
    assert.equal(req.calls[0][0], '/cnc/api/watch/files');
});

test('apiRequest sends JSON or raw bodies and reports the server message', async () => {
    const { apiRequest } = await import('../src/js/session.js');
    const calls = [];
    const fetchFn = async (path, init) => {
        calls.push({ path, init });
        if (path.includes('missing')) {
            return { ok: false, status: 404, json: async () => ({ msg: 'File not found' }) };
        }
        return { ok: true, status: 200, json: async () => ({ done: true }) };
    };
    assert.deepEqual(await apiRequest('/api/watch/files', { token: 't', method: 'POST', json: { path: 'pcb' }, fetchFn }), { done: true });
    assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer t');
    assert.equal(calls[0].init.body, '{"path":"pcb"}');

    await apiRequest('/api/watch/file?file=a.nc', { token: 't', method: 'PUT', body: 'G0 X0', fetchFn });
    assert.equal(calls[1].init.headers['Content-Type'], 'application/octet-stream');
    assert.equal(calls[1].init.body, 'G0 X0');

    await assert.rejects(apiRequest('/api/watch/file?file=missing', { token: 't', fetchFn }),
        (err) => err.message === 'File not found' && err.status === 404);
});
