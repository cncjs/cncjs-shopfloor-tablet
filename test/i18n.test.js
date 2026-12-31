import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { LANGUAGES, chooseLanguage, matchLanguage, readCncjsLanguage, setLanguage, t } from '../src/js/i18n.js';
import { buildEnglish, htmlTexts, scriptTexts } from '../tools/extract-texts.mjs';

test('the languages are the ones cncjs has', () => {
    assert.deepEqual(Object.keys(LANGUAGES).sort(),
        ['cs', 'de', 'en', 'es', 'fr', 'hu', 'it', 'ja', 'nb', 'nl', 'pt', 'pt-br', 'ru', 'tr', 'uk', 'zh-cn', 'zh-tw']);
});

test('language tags are matched to them', () => {
    assert.equal(matchLanguage('de-AT'), 'de');
    assert.equal(matchLanguage('pt_BR'), 'pt-br');
    assert.equal(matchLanguage('pt-PT'), 'pt');
    assert.equal(matchLanguage('zh-Hant-TW'), 'zh-tw');
    assert.equal(matchLanguage('zh'), 'zh-cn');
    assert.equal(matchLanguage('no'), 'nb');
    assert.equal(matchLanguage('pl'), '');
    assert.equal(matchLanguage(''), '');
});

test('the device setting wins, then cncjs, then the browser, then English', () => {
    assert.equal(chooseLanguage({ setting: 'fr', cncjs: 'de', browser: ['es'] }), 'fr');
    assert.equal(chooseLanguage({ setting: 'auto', cncjs: 'de', browser: ['es'] }), 'de');
    assert.equal(chooseLanguage({ setting: 'auto', cncjs: '', browser: ['pl', 'es-MX'] }), 'es');
    assert.equal(chooseLanguage({ setting: 'auto', browser: ['pl'] }), 'en');
    assert.equal(chooseLanguage({ setting: 'xx', cncjs: 'ja' }), 'ja');
});

test("cncjs's language is read from localStorage, else the cookie", () => {
    const win = (stored, cookie) => ({ localStorage: { getItem: () => stored }, document: { cookie } });
    assert.equal(readCncjsLanguage(win('de', 'lang=fr')), 'de');
    assert.equal(readCncjsLanguage(win(null, 'a=1; lang=zh-tw; b=2')), 'zh-tw');
    assert.equal(readCncjsLanguage(win(null, '')), '');
});

test('[I18N-04] t() translates, falls back to English, fills placeholders and picks plurals', () => {
    setLanguage('de', { Stop: 'Stopp', 'Line {{n}}': 'Zeile {{n}}', '{{count}} lines_one': 'eine Zeile', '{{count}} lines_other': '{{count}} Zeilen' },
        { '{{count}} lines_one': '{{count}} line', '{{count}} lines_other': '{{count}} lines' });
    assert.equal(t('Stop'), 'Stopp');
    assert.equal(t('Not translated'), 'Not translated');
    assert.equal(t('Line {{n}}', { n: 3 }), 'Zeile 3');
    assert.equal(t('{{count}} lines', { count: 1 }), 'eine Zeile');
    assert.equal(t('{{count}} lines', { count: 5 }), '5 Zeilen');
    setLanguage('en', {}, { '{{count}} lines_one': '{{count}} line', '{{count}} lines_other': '{{count}} lines' });
    assert.equal(t('{{count}} lines', { count: 1 }), '1 line');
    assert.equal(t('Missing {{x}}', {}), 'Missing {{x}}');
});

test('the extractor finds page texts outside code and t() keys in scripts', () => {
    const html = '<p title="Hint">Hello\n   world</p><svg><text>Not me</text></svg><b translate="no">G0 <i>X</i></b><button aria-label="Close">×</button>';
    assert.deepEqual([...htmlTexts(html)].sort(), ['Close', 'Hello world', 'Hint']);
    const { texts, plurals } = scriptTexts("t('A'); t(\"B {{x}}\", { x }); t(`C`); t('{{count}} lines', { count: n }); t(`D ${x}`);");
    assert.deepEqual([...texts].sort(), ['A', 'B {{x}}', 'C']);
    assert.deepEqual([...plurals], ['{{count}} lines']);
});

test('[I18N-02] en.json lists every text (run node tools/extract-texts.mjs after changing texts)', () => {
    const current = JSON.parse(readFileSync(new URL('../src/locales/en.json', import.meta.url)));
    const built = buildEnglish();
    assert.deepEqual(Object.keys(current).sort(), Object.keys(built).sort());
});

test('[I18N-01] every translation file is valid JSON with only known texts and the same placeholders', () => {
    const english = JSON.parse(readFileSync(new URL('../src/locales/en.json', import.meta.url)));
    const dir = new URL('../src/locales/', import.meta.url);
    const placeholders = (text) => [...String(text).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort().join(',');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
        const code = file.replace('.json', '');
        assert.ok(code in LANGUAGES, `${file} is a known language`);
        const texts = JSON.parse(readFileSync(new URL(file, dir)));
        for (const [key, value] of Object.entries(texts)) {
            const base = key.replace(/_(zero|one|two|few|many|other)$/, '');
            assert.ok(key in english || `${base}_other` in english, `${file}: "${key}" is not in en.json`);
            assert.equal(typeof value, 'string', `${file}: "${key}"`);
            if (!/_(zero|one|two|few|many)$/.test(key)) {
                assert.equal(placeholders(value), placeholders(key.replace(/_other$/, '')), `${file}: placeholders of "${key}"`);
            }
        }
    }
});
