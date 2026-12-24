/*
 * Rules for the MDI panel, without DOM: Grbl error and alarm texts, how
 * console lines are shown, the command history, the G-code keyboard, and
 * the context cncjs expects with a macro.
 *
 * Commands are written straight to the controller, like the cncjs Console;
 * the panel refuses them while a job runs or is paused.
 */

import { t, mark } from './i18n.js';

/** Grbl 1.1 alarm codes: a short title and what to do. */
export const GRBL_ALARMS = Object.freeze({
    1: [mark('Hard limit'), mark('A limit switch was hit. Position is likely lost: home before running a job.')],
    2: [mark('Soft limit'), mark('A move would leave the machine travel. Position is kept; you can unlock.')],
    3: [mark('Reset during motion'), mark('Grbl cannot guarantee the position. Home before running a job.')],
    4: [mark('Probe fail'), mark('The probe was not in the expected state before the probe cycle started.')],
    5: [mark('Probe fail'), mark('The probe did not make contact within the programmed travel.')],
    6: [mark('Homing fail'), mark('The homing cycle was reset.')],
    7: [mark('Homing fail'), mark('The safety door was opened during homing.')],
    8: [mark('Homing fail'), mark('The limit switch did not clear when pulling off. Check the pull-off setting ($27) and the wiring.')],
    9: [mark('Homing fail'), mark('The limit switch was not found within the search distance. Check the max travel ($130–$132) and the wiring.')]
});

/** Grbl 1.1 error codes. */
export const GRBL_ERRORS = Object.freeze({
    1: mark('A G-code word is missing its letter.'),
    2: mark('A number is missing or not valid.'),
    3: mark('Unknown $ command.'),
    4: mark('A negative value was given where a positive one is needed.'),
    5: mark('Homing is not enabled ($22).'),
    6: mark('Step pulse time must be greater than 3 µs.'),
    7: mark('EEPROM read failed; settings were restored to defaults.'),
    8: mark('This $ command needs Grbl to be idle.'),
    9: mark('G-code is locked out during an alarm or a jog.'),
    10: mark('Soft limits need homing to be enabled.'),
    11: mark('The line is too long.'),
    12: mark('The value exceeds the maximum step rate.'),
    13: mark('The safety door is open.'),
    14: mark('The line is too long for EEPROM.'),
    15: mark('The jog target exceeds the machine travel.'),
    16: mark('Not a valid jog command.'),
    17: mark('Laser mode needs PWM output.'),
    20: mark('Unsupported or invalid G-code command.'),
    21: mark('More than one command from the same modal group.'),
    22: mark('Feed rate is not set.'),
    23: mark('This command needs an integer value.'),
    24: mark('Two commands in the line both need the axis words.'),
    25: mark('A word is repeated in the line.'),
    26: mark('The command needs axis words, but there are none.'),
    27: mark('Line number out of range.'),
    28: mark('The command is missing a P or L value.'),
    29: mark('Only G54–G59 are supported.'),
    30: mark('G53 needs G0 or G1 to be active.'),
    31: mark('Axis words given while G80 (motion cancel) is active.'),
    32: mark('The arc has no axis words in the selected plane.'),
    33: mark('The motion target is invalid (impossible arc, or probe target is the current position).'),
    34: mark('The radius arc could not be computed.'),
    35: mark('The offset arc is missing I, J or K in the selected plane.'),
    36: mark('Unused words left in the line.'),
    37: mark('G43.1 can only offset the configured tool length axis.'),
    38: mark('Tool number too large.')
});

/**
 * @brief Classifies a console line and adds an explanation for Grbl errors and alarms.
 * @param message - { dir: 'in' | 'out' | 'note', text }; 'note' lines are this device's own markers
 * @return { kind: 'sent' | 'ok' | 'error' | 'alarm' | 'info' | 'marker', text, note }
 */
export function describeLine({ dir, text }) {
    if (dir === 'note') {
        return { kind: 'marker', text: `▸ ${text}`, note: '' };
    }
    if (dir === 'out') {
        return { kind: 'sent', text: `> ${text}`, note: '' };
    }
    const trimmed = String(text).trim();
    if (trimmed === 'ok') {
        return { kind: 'ok', text: trimmed, note: '' };
    }
    let match = /^error:(\d+)/i.exec(trimmed);
    if (match) {
        return { kind: 'error', text: trimmed, note: GRBL_ERRORS[Number(match[1])] ? t(GRBL_ERRORS[Number(match[1])]) : '' };
    }
    match = /^ALARM:(\d+)/i.exec(trimmed);
    if (match) {
        const alarm = GRBL_ALARMS[Number(match[1])];
        return { kind: 'alarm', text: trimmed, note: alarm ? t(alarm[0]) : '' };
    }
    return { kind: 'info', text: trimmed, note: '' };
}

/**
 * @brief Finds the code of the most recent alarm in the console.
 * @param messages - the model's messages
 * @return the alarm number, or null
 */
export function lastAlarmCode(messages) {
    for (let i = messages.length - 1; i >= 0; i--) {
        const match = messages[i].dir === 'in' ? /^ALARM:(\d+)/i.exec(String(messages[i].text).trim()) : null;
        if (match) {
            return Number(match[1]);
        }
    }
    return null;
}

/**
 * @brief Words the alarm card.
 * @param code - the alarm number, or null when unknown
 * @return { title, text }
 */
export function describeAlarm(code) {
    const alarm = GRBL_ALARMS[code];
    if (!alarm) {
        return { title: t('Alarm'), text: t('Home the machine, or unlock it if you are sure of its position.') };
    }
    return { title: t('ALARM:{{code}} · {{value}}', { code, value: t(alarm[0]) }), text: t(alarm[1]) };
}

/**
 * @brief Tells whether commands can be sent.
 * @param options.connected - whether the port is open
 * @param options.workflow - 'idle', 'running' or 'paused'
 * @return true when MDI and macros may be used
 */
export function canSendCommands({ connected, workflow }) {
    return connected && workflow === 'idle';
}

/**
 * @brief Reads the number of recent commands to show.
 * @param text - what was typed
 * @return a whole number 0–20, or null when not valid
 */
export function parseRecentShown(text) {
    const value = Number(String(text).trim());
    return Number.isInteger(value) && value >= 0 && value <= 20 ? value : null;
}

/**
 * @brief Adds a command to the history: most recent first, no duplicates.
 * @param history - previous commands
 * @param command - the command sent
 * @param max - how many to keep
 * @return the new history
 */
export function pushHistory(history, command, max = 20) {
    const line = String(command).trim();
    if (!line) {
        return history;
    }
    return [line, ...history.filter((entry) => entry !== line)].slice(0, max);
}

/**
 * @brief Inserts a key into the command at the caret.
 *
 * A letter typed right after a value gets a space in front, so "G0" then
 * "X" reads "G0 X". Values keep their characters together.
 *
 * @param value - the command so far
 * @param caret - where the caret is
 * @param key - the key: a letter, a digit, '.', '-', ' ', or other symbols
 * @return { value, caret }
 */
export function insertKey(value, caret, key) {
    const before = value.slice(0, caret);
    const after = value.slice(caret);
    const insert = /^[A-Z]$/.test(key) && /[0-9.\]]$/.test(before) ? ` ${key}` : key;
    return { value: before + insert + after, caret: caret + insert.length };
}

/**
 * @brief Removes the character before the caret.
 * @param value - the command so far
 * @param caret - where the caret is
 * @return { value, caret }
 */
export function backspace(value, caret) {
    if (caret <= 0) {
        return { value, caret: 0 };
    }
    return { value: value.slice(0, caret - 1) + value.slice(caret), caret: caret - 1 };
}

/**
 * @brief Builds the context cncjs evaluates macro expressions with ([xmin], [xmax] ...).
 *
 * The cncjs UI passes the loaded program's bounds; the server adds the
 * machine and work positions itself.
 *
 * @param bounds - the loaded program's box in mm, or null
 * @return { xmin, xmax, ymin, ymax, zmin, zmax }
 */
export function macroContext(bounds) {
    const pick = (side, axis) => (bounds ? Number(bounds[side][axis].toFixed(3)) : 0);
    return {
        xmin: pick('min', 'x'), xmax: pick('max', 'x'),
        ymin: pick('min', 'y'), ymax: pick('max', 'y'),
        zmin: pick('min', 'z'), zmax: pick('max', 'z')
    };
}

/**
 * @brief Shortens macro content for a confirmation: the first lines, then '…'.
 * @param content - the macro's G-code
 * @param lines - how many lines to show
 * @return the text
 */
export function previewMacro(content, lines = 4) {
    const all = String(content || '').split('\n').map((line) => line.trim()).filter(Boolean);
    return all.slice(0, lines).join('\n') + (all.length > lines ? '\n…' : '');
}
