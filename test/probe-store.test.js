import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createProbeStore, removeProfile, upsertProfile } from '../src/js/probe/store.js';
import { normalizeProfile, SCHEMA_VERSION } from '../src/js/probe/profiles.js';
import { describeProfile, readProfileForm } from '../src/js/views/probe-profiles.js';

// A fake /api/state that keeps state.probe like cncjs (404 until saved).
function fakeServer(initial) {
    const server = { stored: initial, posts: [] };
    server.api = async (path, { method = 'GET', json } = {}) => {
        assert.equal(path, '/api/state?key=probe');
        if (method === 'POST') {
            server.posts.push(json);
            server.stored = structuredClone(json);
            return { err: false };
        }
        if (server.stored === undefined) {
            const err = new Error('Not found');
            err.status = 404;
            throw err;
        }
        return structuredClone(server.stored);
    };
    return server;
}

test('a list gets a profile added, replaced or removed by id', () => {
    const a = { id: 'a', name: 'A' };
    const b = { id: 'b', name: 'B' };
    assert.deepEqual(upsertProfile([a], b), [a, b]);
    assert.deepEqual(upsertProfile([a, b], { id: 'a', name: 'A2' }), [{ id: 'a', name: 'A2' }, b]);
    assert.deepEqual(removeProfile([a, b], 'a'), [b]);
});

test('nothing saved yet reads as no profiles', async () => {
    const server = fakeServer(undefined);
    const store = createProbeStore({ api: server.api });
    assert.deepEqual(await store.load(), []);
    assert.equal(store.get().loaded, true);
});

test('saving reads the server first, so another device\'s profile is kept', async () => {
    const server = fakeServer({ version: 1, profiles: [normalizeProfile({ id: 'one', kind: 'plate' })] });
    const store = createProbeStore({ api: server.api });
    await store.load();
    // Another device adds a profile after this one loaded.
    server.stored.profiles.push(normalizeProfile({ id: 'other', kind: 'probe3d' }));
    const seen = [];
    store.subscribe((profiles) => seen.push(profiles.map((p) => p.id)));
    await store.save({ id: 'new', kind: 'needle', name: 'Needle' });
    assert.deepEqual(server.posts.at(-1).profiles.map((p) => p.id), ['one', 'other', 'new']);
    assert.equal(server.posts.at(-1).version, SCHEMA_VERSION);
    assert.deepEqual(seen, [['one', 'other', 'new']]);

    await store.remove('one');
    assert.deepEqual(server.stored.profiles.map((p) => p.id), ['other', 'new']);
});

test('a server error is passed on and changes nothing', async () => {
    const store = createProbeStore({ api: async () => { throw Object.assign(new Error('Forbidden'), { status: 403 }); } });
    await assert.rejects(store.load(), /Forbidden/);
    await assert.rejects(store.save({ id: 'x' }), /Forbidden/);
    assert.deepEqual(store.get().profiles, []);
});

const draft = (values) => ({ ...normalizeProfile({ kind: 'plate' }), ...values });
const text = (values) => ({
    thickness: '20', wall: '0', tipDiameter: '', fastFeed: '100', search: '15',
    release: '1', pause: '0.5', retract: '5', moveFeed: '500', slowFeed: '25', ...values,
});

test('the form is read with commas, and only the fields the kind uses are needed', () => {
    const { profile, problems } = readProfileForm(draft({ name: 'Plate' }), text({ thickness: '19,5' }));
    assert.deepEqual(problems, []);
    assert.equal(profile.thickness, 19.5);
    assert.equal(profile.name, 'Plate');

    const probe = readProfileForm(draft({ kind: 'probe3d', operations: ['z', 'bore'] }), text({ thickness: 'x', tipDiameter: '2' }));
    assert.deepEqual(probe.problems, []);
    assert.equal(probe.profile.tipDiameter, 2);
});

test('the form explains what is wrong', () => {
    const { profile, problems } = readProfileForm(draft({ operations: [] }), text({ fastFeed: '0', release: '0', retract: '0' }));
    assert.equal(profile, null);
    assert.deepEqual(problems, [
        'Feed must be a number above 0.',
        'Release distance must be a number above 0.',
        'Choose at least one use.',
    ]);
    const noTip = readProfileForm(draft({ kind: 'needle', operations: ['z'] }), text({ tipDiameter: '' }));
    assert.deepEqual(noTip.problems, ['Tip diameter must be a number of 0 or more.']);
});

test('a profile is described in one line', () => {
    assert.equal(describeProfile(normalizeProfile({ kind: 'plate', thickness: 20 })), 'Touch plate or block · 20 mm thick · Z surface, Edge');
    assert.equal(describeProfile(normalizeProfile({ kind: 'probe3d', tipDiameter: 2, operations: ['bore'] })), '3D touch probe · tip 2 mm · Bore center');
});
