/*
 * Helpers for the end-to-end tests: a mock cncjs server, a browser, and a
 * tablet page connected to the simulated machine.
 *
 * Each test file starts its own server and browser (setup() in a before()
 * hook), so the files can run in parallel. Each page gets its own machine:
 * the machine lives in the page's fake Socket.IO client.
 *
 * The browser is Playwright's Chromium. Set CHROME_PATH to use another
 * Chromium-based browser instead, e.g. CHROME_PATH=/usr/bin/google-chrome.
 * HEADED=1 shows the browser window.
 */

import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startMockServer } from './mock/server.mjs';

export const TABLET = { width: 1138, height: 712 };
export const PHONE = { width: 390, height: 844 };

const SETTINGS_KEY = 'cncjs-shopfloor-tablet';
const CONNECTED = { autoConnect: true, port: '/dev/ttyUSB0' };

/**
 * @brief Starts the mock server and a browser for one test file.
 * @param serverOptions - passed to startMockServer()
 * @return { server, browser, open, teardown }
 */
export async function setup(serverOptions = {}) {
    const server = await startMockServer(serverOptions);
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_PATH || undefined,
        headless: !process.env.HEADED,
        args: ['--no-sandbox']
    });
    const contexts = [];

    /**
     * @brief Opens the tablet in a fresh browser context.
     * @param options.hash - the route, e.g. 'jog' or 'files'
     * @param options.query - query string for the mock machine, e.g. 'mock=alarm&units=in'
     * @param options.viewport - TABLET (default) or PHONE, or any size
     * @param options.settings - device settings to start with; connected to the mock port by default.
     *        Pass null to start without settings (the connect screen).
     * @param options.colorScheme - 'light' or 'dark'
     * @param options.url - the page to open, the mock's tablet address by default
     * @return {Promise} resolving to a Playwright page with page.errors (page errors and console errors)
     */
    async function open({ hash = '', query = '', viewport = TABLET, settings = {}, colorScheme = 'light', url = server.tabletUrl } = {}) {
        const context = await browser.newContext({ viewport, colorScheme, hasTouch: true });
        contexts.push(context);
        if (settings !== null) {
            await context.addInitScript(([key, value]) => {
                if (!sessionStorage.getItem('e2e-seeded')) {
                    localStorage.setItem(key, value);
                    sessionStorage.setItem('e2e-seeded', '1');
                }
            }, [SETTINGS_KEY, JSON.stringify({ ...CONNECTED, ...settings })]);
        }
        const page = await context.newPage();
        page.errors = [];
        page.on('pageerror', (err) => page.errors.push(String(err)));
        page.on('console', (msg) => {
            // A 404 for an unset /api/state key is how cncjs answers; the browser logs it as an error.
            if (msg.type() === 'error' && !/^Failed to load resource/.test(msg.text())) {
                page.errors.push('console: ' + msg.text());
            }
        });
        await page.goto(`${url}${query ? '?' + query : ''}${hash ? '#/' + hash : ''}`);
        if (settings !== null) {
            // Connected: the state pill shows a machine state (or a lost port), not Offline or Connecting.
            await page.waitForFunction(() => /Idle|Alarm|Hold|Run|Door|lost/i.test(document.querySelector('#state-pill')?.textContent || ''));
        }
        return page;
    }

    async function teardown() {
        await Promise.all(contexts.map((c) => c.close().catch(() => {})));
        await browser.close();
        await server.close();
    }

    return { server, browser, open, teardown };
}

/**
 * @brief Waits until a function in the page returns a truthy value.
 * @param page - the page
 * @param fn - function run in the page
 * @param arg - argument for fn
 * @param timeout - ms, default 5000
 */
export async function until(page, fn, arg, timeout = 5000) {
    await page.waitForFunction(fn, arg, { timeout });
}

/** @return the lines the tablet sent with writeln */
export function writes(page) {
    return page.evaluate(() => window.__writes || []);
}

/** @return the cncjs commands the tablet sent, as text, e.g. 'gcode:start' */
export function commands(page) {
    return page.evaluate(() => window.__commands || []);
}

/** @return the G-code sent with the 'gcode' command, one entry per line */
export async function gcodeSent(page) {
    const cmds = await page.evaluate(() => window.__cmds || []);
    return cmds.filter((c) => c[0] === 'gcode').flatMap((c) => [].concat(c[1]).join('\n').split('\n')).filter(Boolean);
}

/** @return everything the tablet sent to the controller: writeln lines and gcode command lines */
export async function sentLines(page) {
    return [...await writes(page), ...await gcodeSent(page)];
}

/** @return the work positions shown, as text */
export function workPositions(page) {
    return page.$$eval('.dro-work', (els) => els.map((e) => e.textContent.trim()));
}

/**
 * @brief Waits until the tablet sent a line matching a pattern.
 * @return the line
 */
export async function waitForSent(page, pattern, timeout = 5000) {
    const source = pattern.source;
    const flags = pattern.flags;
    await until(page, ([s, f]) => {
        const re = new RegExp(s, f);
        const cmds = (window.__cmds || []).filter((c) => c[0] === 'gcode').flatMap((c) => [].concat(c[1]).join('\n').split('\n'));
        return [...(window.__writes || []), ...cmds].some((l) => re.test(l));
    }, [source, flags], timeout);
    return (await sentLines(page)).find((l) => pattern.test(l));
}

/** @return whether the confirm dialog is open */
export function confirmOpen(page) {
    return page.evaluate(() => !!document.querySelector('#confirm-dialog')?.open);
}

/** @brief Fails the test if the page had errors. */
export function assertNoErrors(page) {
    assert.deepEqual(page.errors, [], 'page errors');
}

export { assert };
