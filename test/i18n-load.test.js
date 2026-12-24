import { test } from 'node:test';
import assert from 'node:assert/strict';
// Its own file, so no other test has set a language before the modules load.

test('no module calls t() while loading: such texts would stay English', async () => {
    const { readdirSync: list, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = new URL('../src/js/', import.meta.url).pathname;
    const files = (dir) => list(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory()
        ? files(join(dir, name))
        : name.endsWith('.js') && name !== 'main.js' ? [join(dir, name)] : []));
    const i18n = await import('../src/js/i18n.js');
    for (const file of files(root)) {
        await import(file);
    }
    assert.deepEqual(i18n.keysBeforeLanguage(), []);
});
