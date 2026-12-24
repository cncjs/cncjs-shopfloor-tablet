/*
 * Translations, in the same languages as cncjs.
 *
 * Like cncjs (i18next with keySeparator off), the key of a text is the
 * English text itself, so code reads naturally and a text without a
 * translation shows in English. Each language has one JSON file,
 * src/locales/<code>.json, mapping the English text to the translation.
 * The format is i18next's, so a later switch to i18next keeps the files:
 *
 *   - placeholders: {{name}}, filled from the values passed to t()
 *   - plurals: the key with _one, _other, ... (Intl.PluralRules categories),
 *     chosen by the `count` value; English plurals are in en.json
 *
 * The language follows cncjs by default (cncjs keeps it in localStorage
 * and a cookie, both named `lang`, on the same origin); each device can
 * choose another one in Settings. A change reloads the page.
 *
 * Kept free of the DOM, except translatePage(), so it can be unit tested.
 */

/** The languages cncjs has, with their names in their own language. */
export const LANGUAGES = Object.freeze({
    cs: 'Čeština',
    de: 'Deutsch',
    en: 'English',
    es: 'Español',
    fr: 'Français',
    hu: 'Magyar',
    it: 'Italiano',
    ja: '日本語',
    nb: 'Norsk bokmål',
    nl: 'Nederlands',
    pt: 'Português (Portugal)',
    'pt-br': 'Português (Brasil)',
    ru: 'Русский',
    tr: 'Türkçe',
    uk: 'Українська',
    'zh-cn': '简体中文',
    'zh-tw': '繁體中文',
});

let language = 'en';
let resources = {};
// Keys asked for before a language was set: a t() call at module level runs
// before initLanguage() and would stay English. A test keeps this empty.
const earlyKeys = [];
let languageSet = false;

/** @return the keys t() was asked for before the language was set */
export function keysBeforeLanguage() {
    return [...earlyKeys];
}

/**
 * @brief Marks a text for translation without translating it, for tables
 *        built when a module loads; translate it where it is shown, with
 *        t(value). The extractor collects mark('...') like t('...').
 * @param key - the English text
 * @return the key
 */
export function mark(key) {
    return key;
}
let pluralRules = new Intl.PluralRules('en');

/**
 * @brief Matches a language tag to one of LANGUAGES.
 * @param tag - e.g. 'de', 'de-AT', 'pt_BR', 'zh-Hant-TW'
 * @return the code, or '' when none fits
 */
export function matchLanguage(tag) {
    const lower = String(tag || '').toLowerCase().replace('_', '-');
    if (!lower) {
        return '';
    }
    if (lower in LANGUAGES) {
        return lower;
    }
    if (lower.startsWith('zh')) {
        return /tw|hk|mo|hant/.test(lower) ? 'zh-tw' : 'zh-cn';
    }
    if (lower.startsWith('pt')) {
        return lower.includes('br') ? 'pt-br' : 'pt';
    }
    if (lower.startsWith('no') || lower.startsWith('nn')) {
        return 'nb';
    }
    const base = lower.split('-')[0];
    return base in LANGUAGES ? base : '';
}

/**
 * @brief Picks the language to show.
 * @param options.setting - the device setting: 'auto' or a code from LANGUAGES
 * @param options.cncjs - cncjs's language (its localStorage or cookie `lang`), or ''
 * @param options.browser - the browser's languages, most wanted first
 * @return a code from LANGUAGES
 */
export function chooseLanguage({ setting = 'auto', cncjs = '', browser = [] } = {}) {
    if (setting && setting !== 'auto' && setting in LANGUAGES) {
        return setting;
    }
    for (const tag of [cncjs, ...browser]) {
        const code = matchLanguage(tag);
        if (code) {
            return code;
        }
    }
    return 'en';
}

/**
 * @brief Reads cncjs's language from its localStorage key or cookie `lang`.
 * @param win - the window
 * @return the stored value, or ''
 */
export function readCncjsLanguage(win = globalThis.window) {
    try {
        const stored = win?.localStorage?.getItem('lang');
        if (stored) {
            return stored;
        }
    } catch {
        // Storage blocked: try the cookie.
    }
    const cookie = /(?:^|;\s*)lang=([^;]*)/.exec(win?.document?.cookie || '');
    return cookie ? decodeURIComponent(cookie[1]) : '';
}

/**
 * @brief Sets the language and its texts; used at start and by the tests.
 * @param code - a code from LANGUAGES
 * @param texts - the language's JSON: English text to translation
 * @param englishPlurals - en.json, for plural keys the language lacks
 */
export function setLanguage(code, texts = {}, englishPlurals = {}) {
    language = code;
    languageSet = true;
    resources = { ...englishPlurals, ...texts };
    try {
        pluralRules = new Intl.PluralRules(code);
    } catch {
        pluralRules = new Intl.PluralRules('en');
    }
}

/** @return the language in use */
export function currentLanguage() {
    return language;
}

/**
 * @brief Translates a text and fills in its placeholders.
 * @param key - the English text, with {{name}} placeholders
 * @param values - values for the placeholders; a number `count` also picks the plural form
 * @return the translated text, or the English one when there is none
 */
export function t(key, values) {
    if (!languageSet) {
        earlyKeys.push(key);
    }
    let text;
    if (values && typeof values.count === 'number') {
        const form = pluralRules.select(values.count);
        text = resources[`${key}_${form}`] ?? resources[`${key}_other`];
    }
    text = text ?? resources[key] ?? key;
    if (values) {
        text = text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name) => (name in values ? String(values[name]) : match));
    }
    return text;
}

/**
 * @brief Loads a language's JSON from src/locales.
 * @param code - a code from LANGUAGES
 * @param fetchFn - fetch, relative to the page
 * @return the texts, or {} when the file can't be read
 */
async function loadTexts(code, fetchFn) {
    try {
        const response = await fetchFn(`locales/${code}.json`, { cache: 'no-cache' });
        return response.ok ? await response.json() : {};
    } catch {
        return {};
    }
}

/**
 * @brief Picks and loads the language at start.
 * @param options.setting - the device setting ('auto' or a code)
 * @param options.win - the window (cncjs's language, the browser's, fetch)
 * @return the code in use
 */
export async function initLanguage({ setting = 'auto', win = globalThis.window } = {}) {
    const code = chooseLanguage({
        setting,
        cncjs: readCncjsLanguage(win),
        browser: win?.navigator?.languages || [win?.navigator?.language],
    });
    const fetchFn = win.fetch.bind(win);
    const [english, texts] = await Promise.all([
        loadTexts('en', fetchFn),
        code === 'en' ? Promise.resolve({}) : loadTexts(code, fetchFn),
    ]);
    setLanguage(code, texts, english);
    if (win?.document?.documentElement) {
        win.document.documentElement.lang = code;
    }
    return code;
}

const TRANSLATED_ATTRIBUTES = ['title', 'aria-label', 'placeholder'];

/**
 * @brief Translates the static texts of the page, once at start, before the
 *        views fill in their own texts.
 *
 * Each text node and the title, aria-label and placeholder attributes are
 * looked up as they are written in index.html; whitespace around a text is
 * kept. Elements with translate="no" (G-code, codes) and their children
 * are skipped.
 *
 * @param root - the element to translate, usually document.body
 */
export function translatePage(root) {
    if (language === 'en') {
        return;
    }
    const doc = root.ownerDocument || root;
    const walker = doc.createTreeWalker(root, 1 | 4, {   // elements and text
        acceptNode(node) {
            if (node.nodeType === 1 && (node.getAttribute('translate') === 'no' || ['SCRIPT', 'STYLE', 'svg'].includes(node.nodeName))) {
                return 2;   // reject, with its children
            }
            return 1;
        },
    });
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
        if (node.nodeType === 3) {
            const match = /^(\s*)(.*?)(\s*)$/s.exec(node.nodeValue);
            if (match[2] && /\p{L}/u.test(match[2])) {
                const translated = t(match[2].replace(/\s+/g, ' '));
                if (translated !== match[2]) {
                    node.nodeValue = match[1] + translated + match[3];
                }
            }
        } else if (node.nodeType === 1) {
            for (const name of TRANSLATED_ATTRIBUTES) {
                const value = node.getAttribute(name);
                if (value && /\p{L}/u.test(value)) {
                    node.setAttribute(name, t(value));
                }
            }
        }
    }
}
