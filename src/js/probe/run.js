/*
 * Rules for running a probing plan from the Probe tab: what must be true
 * before it may start, and reading Grbl's probe reports while it runs.
 *
 * Kept free of the DOM so it can be unit tested.
 */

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
        blocking.push('Connect to the machine first.');
    } else if (state.controllerType !== 'Grbl') {
        blocking.push(`Probing works with Grbl for now; this machine runs ${state.controllerType || 'another controller'}.`);
    } else if (state.workflow !== 'idle') {
        blocking.push('A job is running or paused.');
    } else if (state.activeState !== 'Idle') {
        blocking.push(`The machine is not idle (${state.activeState || 'unknown'}).`);
    }
    if (!state.profile) {
        blocking.push('Choose a probe.');
    } else {
        if (state.profile.spindleOff && (state.spindle === 'M3' || state.spindle === 'M4')) {
            blocking.push('Stop the spindle first (M5).');
        }
        if (state.probeInput) {
            blocking.push('The probe input is active already: check that nothing touches, and the wiring.');
        } else if (state.profile.checkContinuity && !state.tapSeen) {
            blocking.push(state.profile.kind === 'plate'
                ? 'Test the connection: touch the plate to the tool and watch the probe light come on.'
                : 'Test the connection: touch the probe tip and watch the probe light come on.');
        }
        if (state.profile.conductiveOnly) {
            notes.push('This probe works only on metal (conductive) workpieces.');
        }
    }
    blocking.push(...(state.planProblems || []));
    return { blocking, notes };
}
