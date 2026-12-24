/*
 * Rules for running a probing plan from the Probe tab: what must be true
 * before it may start, and reading Grbl's probe reports while it runs.
 *
 * Kept free of the DOM so it can be unit tested.
 */

import { t } from '../i18n.js';

/**
 * @brief Reads a Grbl probe report.
 * @param line - a line from the controller, e.g. '[PRB:-10.000,-5.000,-62.415:1]'
 * @return { x, y, z, ok } with numbers, or null when the line is no probe report
 */
export function parseProbeReport(line) {
    const m = /^\[PRB:([-\d.]+),([-\d.]+),([-\d.]+)(?:,[-\d.]+)*:([01])\]$/.exec(String(line).trim());
    if (!m) {
        return null;
    }
    return { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]), ok: m[4] === '1' };
}

/**
 * @brief Converts a probe report to millimeters.
 * @param report - from parseProbeReport()
 * @param reportInches - true when Grbl's $13=1
 * @return the contact { x, y, z } in mm
 */
export function contactInMm(report, reportInches) {
    const k = reportInches ? 25.4 : 1;
    return { x: report.x * k, y: report.y * k, z: report.z * k };
}

/**
 * @brief Counts the touches a plan makes.
 * @param plan - a plan from buildPlan()
 * @return the number of G38.2 probes, fast and slow passes alike
 */
export function countProbes(plan) {
    return plan.steps.filter((step) => step.kind === 'probe').length;
}

/**
 * @brief Tells whether Grbl reports its probe input as active.
 * @param machine - the machine slice of the model
 * @return true when the Pn: field contains P
 */
export function isProbeInputActive(machine) {
    return String(machine?.pins || '').includes('P');
}

/**
 * @brief Tells what Stop should do next, from Grbl's state after the feed hold.
 *
 * Stop holds the motion, then resets Grbl once the machine stands still.
 * The reset drops whatever Grbl still has queued (a line the feeder sent
 * before it was stopped), so Resume can't carry on with the probing, and
 * the G91 the sequence uses is gone. Reset while the axes move would cost
 * the position (ALARM:3); after a completed hold Grbl keeps it.
 *
 * @param machine - the machine slice of the model
 * @return 'reset' when it is safe to reset now, 'wait' while the axes still
 *         move, or 'none' when there is nothing to reset (Alarm, Door, ...)
 */
export function stopStep(machine) {
    const state = machine?.activeState;
    if (state === 'Idle' || (state === 'Hold' && machine.subState === 0)) {
        return 'reset';
    }
    if (state === 'Run' || state === 'Hold' || state === 'Jog') {
        return 'wait';
    }
    return 'none';
}

/** How long Stop waits for the hold to complete before it gives up, in ms. */
export const STOP_HOLD_TIMEOUT = 3000;

/**
 * @brief Checks what stands in the way of probing now.
 * @param state.controllerType - 'Grbl', 'Marlin', ...
 * @param state.connected - true when a port is open
 * @param state.workflow - 'idle', 'running' or 'paused'
 * @param state.activeState - Grbl's state, e.g. 'Idle', 'Alarm'
 * @param state.spindle - the modal spindle word, 'M3', 'M4' or 'M5'
 * @param state.probeInput - true when the probe input is active now
 * @param state.profile - the chosen profile, or null
 * @param state.tapSeen - true when the probe input was seen active since the last run
 * @param state.planProblems - the plan's problems, from buildPlan()
 * @return { blocking, notes }: reasons it can't start, and reminders
 */
export function checkReadiness(state) {
    const blocking = [];
    const notes = [];
    if (!state.connected) {
        blocking.push(t('Connect to the machine first.'));
    } else if (state.controllerType !== 'Grbl') {
        blocking.push(t('Probing works with Grbl for now; this machine runs {{value}}.', { value: state.controllerType || t('another controller') }));
    } else if (state.workflow !== 'idle') {
        blocking.push(t('A job is running or paused.'));
    } else if (state.activeState !== 'Idle') {
        blocking.push(t('The machine is not idle ({{state}}).', { state: state.activeState || t('unknown') }));
    }
    if (!state.profile) {
        blocking.push(t('Choose a probe.'));
    } else {
        if (state.profile.spindleOff && (state.spindle === 'M3' || state.spindle === 'M4')) {
            blocking.push(t('Stop the spindle first (M5).'));
        }
        if (state.probeInput) {
            blocking.push(t('The probe input is active already: check that nothing touches, and the wiring.'));
        } else if (state.profile.checkContinuity && !state.tapSeen) {
            blocking.push(state.profile.kind === 'plate'
                ? t('Test the connection: touch the plate to the tool and watch the probe light come on.')
                : t('Test the connection: touch the probe tip and watch the probe light come on.'));
        }
        if (state.profile.conductiveOnly) {
            notes.push(t('This probe works only on metal (conductive) workpieces.'));
        }
    }
    blocking.push(...(state.planProblems || []));
    return { blocking, notes };
}

/**
 * @brief Tells whether a line of a sequence goes to the controller.
 *
 * Comments and the cncjs % lines are handled by the cncjs feeder and never
 * written, so they get no reply.
 *
 * @param line - a line of the sequence
 * @return true when the controller sees it and answers ok or error
 */
export function isSentLine(line) {
    return Boolean(line) && !line.startsWith(';') && !line.startsWith('%');
}

/**
 * @brief Makes a pattern that matches a sequence line as cncjs writes it.
 *
 * cncjs replaces each [expr] with its value before writing, so there a
 * number (or NaN) stands in the written line.
 *
 * @param line - a line of the sequence
 * @return a RegExp for the whole written line
 */
export function writtenLinePattern(line) {
    const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = line.split(/\[[^\]]*\]/);
    return new RegExp(`^${parts.map(escape).join('(?:-?\\d+(?:\\.\\d+)?(?:e[-+]?\\d+)?|NaN)')}$`);
}

/**
 * @brief Follows a probing run in the controller's messages.
 *
 * Grbl answers each line it receives with ok or error:N, in order. Other
 * devices on the same port (the full cncjs interface, a pendant) send
 * lines too, and every client sees all of them. So the tracker pairs each
 * reply with the oldest written line still waiting for one, and only an
 * error for one of the run's own lines stops the run. ALARM stops the
 * machine, so it stops the run whoever caused it. Lines written before the
 * run started have their replies counted out first.
 *
 * @param lines - the run's lines, from toGcode()
 * @param options.pendingBefore - how many lines written before the run still wait for a reply
 * @return { write(text), read(text), state() }; write and read take the
 *         messages written to and read from the controller, in order
 */
export function createRunTracker(lines, { pendingBefore = 0 } = {}) {
    const sent = lines.map((line, index) => ({ line, index })).filter(({ line }) => isSentLine(line));
    const patterns = sent.map(({ line }) => writtenLinePattern(line));
    // Each probe line reports one contact ([PRB:...]).
    const probes = sent.filter(({ line }) => /\bG38\.[2-5]\b/i.test(line)).length;
    const waiting = Array.from({ length: Math.max(0, pendingBefore) }, () => ({ ours: false }));
    let nextOwn = 0;       // the next of the run's lines expected to be written
    let acknowledged = 0;  // the run's lines answered with ok
    let failed = '';
    const contacts = [];

    return {
        /**
         * @brief Notes a line written to the controller.
         * @param text - the line, as echoed by cncjs
         */
        write(text) {
            const line = String(text).trim();
            if (!line) {
                return;
            }
            if (nextOwn < sent.length && patterns[nextOwn].test(line)) {
                waiting.push({ ours: true, own: nextOwn });
                nextOwn += 1;
            } else {
                waiting.push({ ours: false });
            }
        },

        /**
         * @brief Notes a line read from the controller.
         * @param text - the line
         */
        read(text) {
            const line = String(text).trim();
            const report = parseProbeReport(line);
            if (report) {
                if (report.ok) {
                    contacts.push(report);
                } else if (!failed) {
                    failed = t('the probe found no contact');
                }
                return;
            }
            if (/^ALARM:/.test(line)) {
                failed = failed || line;
                return;
            }
            const isOk = line === 'ok';
            const isError = /^error:/.test(line);
            if (!isOk && !isError) {
                return;
            }
            const answered = waiting.shift();
            if (!answered?.ours) {
                return;
            }
            if (isOk) {
                acknowledged = answered.own + 1;
            } else if (!failed) {
                failed = t('the controller refused "{{line}}" ({{reply}})', { line: sent[answered.own].line, reply: line });
            }
        },

        /**
         * @brief Ends a run whose contact reports are still missing.
         *
         * Grbl reports a contact before it answers the probe line, but a
         * controller (or simulator) may answer first and report later, or
         * not at all. Called once the machine has stopped without the
         * report: the run fails instead of ending without a result.
         */
        giveUpOnReports() {
            if (!failed && contacts.length < probes) {
                failed = t('the probe found no contact');
            }
        },

        /**
         * @brief Returns how far the run is.
         * @return { contacts, failed, done, allAnswered, missingContacts, acknowledgedLines }:
         *         contacts as reported (in the controller's units); done when
         *         every line was answered and every probe reported its contact,
         *         or the run failed; allAnswered when every line was answered;
         *         missingContacts is the number of probes still to report;
         *         acknowledgedLines is the number of the run's lines (from the
         *         start of lines) that were answered with ok
         */
        state() {
            const allAnswered = acknowledged === sent.length;
            const missingContacts = Math.max(0, probes - contacts.length);
            return {
                contacts: [...contacts],
                failed,
                done: Boolean(failed) || (allAnswered && missingContacts === 0),
                allAnswered,
                missingContacts,
                acknowledgedLines: acknowledged === 0 ? 0 : sent[acknowledged - 1].index + 1,
            };
        },
    };
}
