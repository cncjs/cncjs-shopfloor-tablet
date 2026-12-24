#!/usr/bin/env node
/*
 * Collects every text to translate and writes src/locales/en.json: each
 * English text mapped to itself, plus the English plural forms. This file
 * is the list translators work from; a test checks that it is up to date.
 *
 *   node tools/extract-texts.mjs          write src/locales/en.json
 *   node tools/extract-texts.mjs --check  only report what is missing or stale
 *
 * Texts come from:
 *   - src/index.html: text nodes and title, aria-label and placeholder
 *     attributes, outside <script>, <style>, <svg> and translate="no"
 *     elements (as translatePage() in src/js/i18n.js does)
 *   - src/js: the literal first argument of t('...'), t("...") or t(`...`)
 *     without ${}; plural keys get _one and _other
 */

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

/**
 * @brief Lists the .js files under a folder.
 * @param dir - the folder
 * @return paths
 */
function jsFiles(dir) {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? jsFiles(path) : name.endsWith('.js') ? [path] : [];
    });
}

const hasLetter = (text) => /\p{L}/u.test(text);
const normalize = (text) => text.replace(/\s+/g, ' ').trim();
const decode = (text) => text.replace(/&nbsp;/g, '\u00a0').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/**
 * @brief Collects the texts of index.html, the way translatePage() sees them.
 * @param html - the page
 * @return the texts
 */
export function htmlTexts(html) {
    const texts = new Set();
    const skip = [];   // tag names of open elements that are skipped
    const tokens = html.replace(/<!--[\s\S]*?-->/g, '').split(/(<[^>]+>)/);
    for (const token of tokens) {
        if (token.startsWith('<')) {
            const close = /^<\/(\w+)/.exec(token);
            if (close) {
                if (skip.length && skip[skip.length - 1].tag === close[1].toLowerCase()) {
                    skip[skip.length - 1].depth -= 1;
                    if (skip[skip.length - 1].depth === 0) {
                        skip.pop();
                    }
                }
                continue;
            }
            const open = /^<(\w+)/.exec(token);
            if (!open) {
                continue;
            }
            const tag = open[1].toLowerCase();
            const selfClosing = /\/>$/.test(token) || ['input', 'img', 'br', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polyline'].includes(tag);
            if (skip.length) {
                if (skip[skip.length - 1].tag === tag && !selfClosing) {
                    skip[skip.length - 1].depth += 1;
                }
                continue;
            }
            if (['script', 'style', 'svg'].includes(tag) || /\stranslate="no"/.test(token)) {
                if (!selfClosing) {
                    skip.push({ tag, depth: 1 });
                }
                continue;
            }
            for (const match of token.matchAll(/\s(title|aria-label|placeholder)="([^"]*)"/g)) {
                const value = decode(match[2]);
                if (hasLetter(value)) {
                    texts.add(value);
                }
            }
        } else if (!skip.length) {
            const text = normalize(decode(token));
            if (text && hasLetter(text)) {
                texts.add(text);
            }
        }
    }
    return texts;
}

/**
 * @brief Collects the t() keys of a script.
 * @param source - the script
 * @return { texts, plurals }: plurals are keys used with a count
 */
export function scriptTexts(source) {
    const texts = new Set();
    const plurals = new Set();
    const pattern = /\b(?:t|mark)\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)\s*(,\s*\{[^}]*\bcount\b\s*[:,}])?/g;
    for (const match of source.matchAll(pattern)) {
        const raw = match[1] ?? match[2] ?? match[3];
        const text = raw.replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n');
        (match[4] ? plurals : texts).add(text);
    }
    return { texts, plurals };
}

/**
 * @brief Builds the content of en.json.
 * @return the object, keys sorted
 */
export function buildEnglish() {
    const texts = htmlTexts(readFileSync(join(ROOT, 'src/index.html'), 'utf8'));
    const plurals = new Set();
    for (const file of jsFiles(join(ROOT, 'src/js'))) {
        const found = scriptTexts(readFileSync(file, 'utf8'));
        found.texts.forEach((text) => texts.add(text));
        found.plurals.forEach((text) => plurals.add(text));
    }
    const english = {};
    for (const text of [...texts].sort()) {
        english[text] = text;
    }
    for (const key of [...plurals].sort()) {
        english[`${key}_one`] = key;
        english[`${key}_other`] = key;
    }
    return english;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const target = join(ROOT, 'src/locales/en.json');
    const built = buildEnglish();
    if (process.argv.includes('--check')) {
        const current = JSON.parse(readFileSync(target, 'utf8'));
        const missing = Object.keys(built).filter((key) => !(key in current));
        const stale = Object.keys(current).filter((key) => !(key in built));
        console.log(`missing ${missing.length}, stale ${stale.length}`);
        missing.forEach((key) => console.log(`+ ${key}`));
        stale.forEach((key) => console.log(`- ${key}`));
        process.exitCode = missing.length || stale.length ? 1 : 0;
    } else {
        // Plural forms written by hand in en.json are kept.
        let current = {};
        try {
            current = JSON.parse(readFileSync(target, 'utf8'));
        } catch {
            // First run.
        }
        for (const key of Object.keys(built)) {
            if (/_(one|other)$/.test(key) && current[key]) {
                built[key] = current[key];
            }
        }
        writeFileSync(target, `${JSON.stringify(built, null, 4)}\n`);
        console.log(`${Object.keys(built).length} texts in src/locales/en.json`);
    }
}
