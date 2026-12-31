import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const bin = fileURLToPath(new URL('../bin/cncjs-shopfloor-tablet.js', import.meta.url));

test('the version in the app matches package.json', () => {
    const main = readFileSync(new URL('../src/js/main.js', import.meta.url), 'utf8');
    assert.equal(main.match(/export const VERSION = '([^']+)'/)[1], pkg.version);
});

test('the package ships the UI and the helper', () => {
    assert.deepEqual(pkg.files, ['bin/', 'src/']);
    assert.equal(pkg.bin['cncjs-shopfloor-tablet'], 'bin/cncjs-shopfloor-tablet.js');
});

test('a prerelease is published under the next tag, not latest', () => {
    if (pkg.version.includes('-')) {
        assert.equal(pkg.publishConfig?.tag, 'next');
    }
});

test('[INS-02] the helper prints the src folder and a .cncrc entry', () => {
    const run = (...args) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8' }).trim();
    assert.equal(run(), `${root}src/`);
    assert.equal(run('--version'), pkg.version);
    assert.deepEqual(JSON.parse(run('--cncrc')), { mountPoints: [{ route: '/tablet', target: `${root}src/` }] });
});
