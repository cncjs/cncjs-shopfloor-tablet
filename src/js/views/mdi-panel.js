/*
 * MDI panel: the controller messages, a command line with a G-code keyboard
 * and recent commands, the cncjs macros, and an alarm card with Home and
 * Unlock.
 *
 * Commands go through the cncjs feeder ('gcode'), as from the cncjs MDI
 * widget. Sending, the keyboard's Send and macros are disabled while a job
 * runs or is paused (the header says why); typing stays possible.
 */

import { $, $$, el } from '../dom.js';
import {
    describeLine, lastAlarmCode, describeAlarm, canSendCommands, pushHistory,
    insertKey, backspace, macroContext, previewMacro
} from '../mdi.js';
import { ACTIVE_STATE } from '../controller-state.js';

const RECENT_SHOWN = 8;

/**
 * @brief Connects the MDI panel.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.settings - the settings store
 * @param options.router - the router, to read macros when the panel is shown
 * @param options.confirm - the confirmation sheet, for macros
 * @param options.api - (path, options) => Promise, an authenticated apiRequest
 * @param options.getProgramBounds - () => the loaded program's box in mm, or null (for macro expressions)
 * @param options.root - the document
 */
export function mountMdiPanel({ model, connection, settings, router, confirm, api, getProgramBounds = () => null, root = document }) {
    const alarmCard = $('#mdi-alarm', root);
    const alarmTitle = $('#mdi-alarm-title', root);
    const alarmText = $('#mdi-alarm-text', root);
    const alarmHome = $('#mdi-alarm-home', root);
    const alarmUnlock = $('#mdi-alarm-unlock', root);
    const hideOkButton = $('#mdi-hide-ok', root);
    const clearButton = $('#mdi-clear', root);
    const consoleBox = $('#mdi-console', root);
    const form = $('#mdi-form', root);
    const input = $('#mdi-input', root);
    const sendButton = $('#mdi-send', root);
    const recent = $('#mdi-recent', root);
    const macrosRow = $('#mdi-macros-row', root);
    const macrosBox = $('#mdi-macros', root);
    const keys = $$('#mdi-keys [data-key]', root);
    const nativeKey = $('#mdi-keys [data-key="native"]', root);

    let clearedBefore = 0;     // messages with a lower id are hidden after Clear
    let shownUpTo = 0;         // highest message id on screen
    let shownHideOk = null;    // the Hide ok state the console was built with
    let historyIndex = -1;     // position while walking the history with the arrow keys
    let macros = [];
    let wasShown = false;

    /**
     * @brief Tells whether commands can be sent now.
     */
    function sendable() {
        const { connection: conn, workflow } = model.get();
        return canSendCommands({ connected: conn.status === 'open', workflow: workflow.state });
    }

    /**
     * @brief Sends a command and remembers it.
     * @param command - the line to send
     * @return true when sent
     */
    function send(command) {
        const line = String(command).trim();
        if (!line || !sendable()) {
            return false;
        }
        connection.gcode(line);
        settings.update({ mdiHistory: pushHistory(settings.get().mdiHistory, line) });
        historyIndex = -1;
        return true;
    }

    /**
     * @brief Builds one console row.
     * @param message - { id, dir, text }
     * @return the element, or null when filtered out
     */
    function consoleRow(message) {
        const line = describeLine(message);
        if (line.kind === 'ok' && settings.get().mdiHideOk) {
            return null;
        }
        return el('div', { class: line.kind },
            line.text,
            line.note ? el('span', { class: 'note' }, ` · ${line.note}`) : null);
    }

    /**
     * @brief Shows new console lines, rebuilding only after Clear or a filter change.
     * Keeps the view at the bottom when it was at the bottom.
     */
    function renderConsole() {
        const { messages } = model.get();
        const atBottom = consoleBox.scrollHeight - consoleBox.scrollTop - consoleBox.clientHeight < 24;
        const hideOk = settings.get().mdiHideOk;
        const lastId = messages.length ? messages[messages.length - 1].id : 0;
        const rebuild = hideOk !== shownHideOk || lastId < shownUpTo;
        if (rebuild) {
            consoleBox.replaceChildren();
            shownUpTo = 0;
            shownHideOk = hideOk;
        }
        const fresh = messages.filter((m) => m.id > shownUpTo && m.id >= clearedBefore);
        const rows = fresh.map(consoleRow).filter(Boolean);
        consoleBox.querySelector('.empty')?.remove();
        consoleBox.append(...rows);
        shownUpTo = Math.max(shownUpTo, lastId);
        // The model keeps the last 500 lines; keep the DOM about that size too.
        while (consoleBox.childElementCount > 600) {
            consoleBox.firstElementChild.remove();
        }
        if (consoleBox.childElementCount === 0) {
            consoleBox.append(el('div', { class: 'empty' }, 'Replies from the controller show here.'));
        }
        if (atBottom || rebuild) {
            consoleBox.scrollTop = consoleBox.scrollHeight;
        }
    }

    /**
     * @brief Shows the alarm card while the machine is in alarm.
     */
    function renderAlarm() {
        const { machine, messages, connection: conn } = model.get();
        const inAlarm = conn.status === 'open' && machine.activeState === ACTIVE_STATE.ALARM;
        alarmCard.hidden = !inAlarm;
        if (inAlarm) {
            const { title, text } = describeAlarm(lastAlarmCode(messages));
            alarmTitle.textContent = title;
            alarmText.textContent = text;
        }
    }

    /**
     * @brief Enables or disables sending, and shows the recent commands.
     */
    function renderControls() {
        const ok = sendable();
        sendButton.disabled = !ok;
        for (const key of keys) {
            if (key.dataset.key === 'send') {
                key.disabled = !ok;
            }
        }
        const history = settings.get().mdiHistory;
        recent.hidden = history.length === 0;
        recent.replaceChildren(...history.slice(0, RECENT_SHOWN).map((command) => el('button', {
            type: 'button',
            class: 'btn mono',
            title: `Put "${command}" in the command line`,
            onclick: () => {
                input.value = command;
                placeCaret(command.length);
            }
        }, command)));
        for (const button of macrosBox.children) {
            button.disabled = !ok;
        }
        hideOkButton.setAttribute('aria-pressed', settings.get().mdiHideOk ? 'true' : 'false');
        const native = settings.get().mdiNativeKeyboard;
        input.inputMode = native ? 'text' : 'none';
        nativeKey.setAttribute('aria-pressed', native ? 'true' : 'false');
        nativeKey.title = native ? 'Use the G-code keyboard only' : 'Also use the device keyboard';
    }

    /**
     * @brief Shows the macros cncjs has.
     */
    function renderMacros() {
        macrosRow.hidden = macros.length === 0;
        macrosBox.replaceChildren(...macros.map((macro) => el('button', {
            type: 'button',
            class: 'btn',
            title: previewMacro(macro.content, 6),
            onclick: () => runMacro(macro)
        }, macro.name)));
        renderControls();
    }

    /**
     * @brief Reads the macros from cncjs.
     */
    async function loadMacros() {
        try {
            const result = await api('/api/macros');
            macros = Array.isArray(result?.records) ? result.records : [];
        } catch {
            macros = [];
        }
        renderMacros();
    }

    /**
     * @brief Runs a macro, after asking when the setting says so.
     * @param macro - { id, name, content }
     */
    async function runMacro(macro) {
        if (!sendable()) {
            return;
        }
        if (settings.get().confirmMacros && !(await confirm.ask({
            title: `Run ${macro.name}?`,
            message: previewMacro(macro.content),
            confirmLabel: 'Run'
        }))) {
            return;
        }
        if (sendable()) {
            connection.command('macro:run', macro.id, macroContext(getProgramBounds()));
        }
    }

    /**
     * @brief Puts the caret at a position without bringing up the device keyboard.
     * @param position - the caret position
     */
    function placeCaret(position) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(position, position);
    }

    /**
     * @brief Handles a key of the G-code keyboard.
     * @param key - the key's data-key value
     */
    function pressKey(key) {
        const caret = input.selectionStart ?? input.value.length;
        let next = null;
        if (key === 'send') {
            if (send(input.value)) {
                input.value = '';
                placeCaret(0);
            }
            return;
        }
        if (key === 'native') {
            settings.update({ mdiNativeKeyboard: !settings.get().mdiNativeKeyboard });
            placeCaret(caret);
            return;
        }
        if (key === 'clear') {
            next = { value: '', caret: 0 };
        } else if (key === 'back') {
            next = backspace(input.value, caret);
        } else {
            next = insertKey(input.value, caret, key);
        }
        input.value = next.value;
        placeCaret(next.caret);
    }

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (send(input.value)) {
            input.value = '';
        }
    });
    // Keep the input's caret when a key is tapped: the key must not take the focus.
    for (const key of keys) {
        key.addEventListener('pointerdown', (event) => event.preventDefault());
        key.addEventListener('click', () => pressKey(key.dataset.key));
    }
    // Up and Down walk the history on a hardware keyboard.
    input.addEventListener('keydown', (event) => {
        const history = settings.get().mdiHistory;
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
            return;
        }
        event.preventDefault();
        historyIndex = Math.max(-1, Math.min(history.length - 1, historyIndex + (event.key === 'ArrowUp' ? 1 : -1)));
        input.value = historyIndex < 0 ? '' : history[historyIndex];
        placeCaret(input.value.length);
    });
    // Typed letters become capitals, as G-code is usually written.
    input.addEventListener('input', () => {
        const caret = input.selectionStart;
        const upper = input.value.toUpperCase();
        if (upper !== input.value) {
            input.value = upper;
            input.setSelectionRange(caret, caret);
        }
    });
    hideOkButton.addEventListener('click', () => settings.update({ mdiHideOk: !settings.get().mdiHideOk }));
    clearButton.addEventListener('click', () => {
        const { messages } = model.get();
        clearedBefore = messages.length ? messages[messages.length - 1].id + 1 : clearedBefore;
        consoleBox.replaceChildren();
        renderConsole();
    });
    alarmHome.addEventListener('click', () => connection.command('homing'));
    alarmUnlock.addEventListener('click', () => connection.command('unlock'));

    model.subscribe(['messages'], () => {
        renderConsole();
        renderAlarm();
    });
    model.subscribe(['machine', 'connection'], renderAlarm);
    model.subscribe(['workflow', 'connection'], renderControls);
    settings.subscribe(() => {
        renderControls();
        renderConsole();
    });
    // Read the macros each time the panel comes into view (they are edited in cncjs).
    router.subscribe(({ panels }) => {
        const shown = panels.includes('mdi');
        if (shown && !wasShown) {
            loadMacros();
            consoleBox.scrollTop = consoleBox.scrollHeight;
        }
        wasShown = shown;
    });

    renderConsole();
    renderAlarm();
    renderControls();
    if (router.current().panels.includes('mdi')) {
        wasShown = true;
        loadMacros();
    }
}
