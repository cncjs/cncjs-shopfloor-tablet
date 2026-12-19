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
    assert.equal(await apiGet('/api/state?key=colorMode', 'tok', ok), 'dark');
    assert.equal(ok.calls[0][1].headers.Authorization, 'Bearer tok');

    await assert.rejects(apiGet('/api/state?key=x', 'tok', fakeFetch(404, {})), /404/);
});
