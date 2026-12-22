/*
 * Converts the controller state that cncjs sends with `controller:state` into
 * one shape for all controllers, so views never need to know which firmware
 * is connected.
 *
 * cncjs sends a different structure per controller type:
 *   Grbl:     { status: { activeState, mpos, wpos, ov: [feed, rapid, spindle] }, parserstate: { modal, tool, feedrate, spindle } }
 *   Smoothie: same as Grbl, without overrides
 *   Marlin:   { pos, modal, ovF, ovS, feedrate, spindle }   (no machine state, no work position)
 *   TinyG:    { sr: { machineState (number), mpos, wpos, modal, tool, feedrate } }
 */

export const ACTIVE_STATE = Object.freeze({
    UNKNOWN: '',
    IDLE: 'Idle',
    RUN: 'Run',
    HOLD: 'Hold',
    JOG: 'Jog',
    HOME: 'Home',
    ALARM: 'Alarm',
    DOOR: 'Door',
    CHECK: 'Check',
    SLEEP: 'Sleep'
});

// TinyG reports a number; see TINYG_MACHINE_STATE_* in cncjs src/server/controllers/TinyG/constants.js
const TINYG_STATES = {
    0: ACTIVE_STATE.UNKNOWN, // initializing
    1: ACTIVE_STATE.IDLE,    // ready
    2: ACTIVE_STATE.ALARM,
    3: ACTIVE_STATE.IDLE,    // program stop
    4: ACTIVE_STATE.IDLE,    // program end
    5: ACTIVE_STATE.RUN,
    6: ACTIVE_STATE.HOLD,
    7: ACTIVE_STATE.RUN,     // probing
    8: ACTIVE_STATE.RUN,     // canned cycle
    9: ACTIVE_STATE.HOME,
    10: ACTIVE_STATE.JOG,
    11: ACTIVE_STATE.DOOR,   // safety interlock
    12: ACTIVE_STATE.ALARM,  // shutdown
    13: ACTIVE_STATE.ALARM   // panic
};

const AXES = ['x', 'y', 'z', 'a', 'b', 'c'];

/**
 * @brief Returns an empty normalized state, used before the first report and after a disconnect.
 * @return the normalized state with zeroed positions
 */
export function emptyControllerState() {
    return {
        type: '',
        activeState: ACTIVE_STATE.UNKNOWN,
        mpos: { x: 0, y: 0, z: 0 },
        wpos: { x: 0, y: 0, z: 0 },
        hasWorkPosition: true,
        modal: {},
        tool: '',
        feedrate: 0,
        spindle: 0,
        actualFeedrate: null,
        actualSpindle: null,
        overrides: { feed: 100, rapid: 100, spindle: 100 },
        pins: ''
    };
}

/**
 * @brief Converts a position object with string values into numbers.
 * @param pos - position as sent by cncjs, e.g. { x: '1.000', y: '2.000', z: '0.000' }
 * @return position with numeric x, y, z and any further axes that are present
 */
export function toPosition(pos) {
    const source = pos || {};
    const result = { x: 0, y: 0, z: 0 };
    for (const axis of AXES) {
        if (source[axis] !== undefined) {
            const value = Number(source[axis]);
            result[axis] = Number.isFinite(value) ? value : 0;
        }
    }
    return result;
}

/**
 * @brief Converts a number-like value, returning a fallback for empty or invalid input.
 * @param value - the value to convert
 * @param fallback - returned when value is not a finite number
 * @return the numeric value or the fallback
 */
function toNumber(value, fallback = 0) {
    const n = Number(value);
    return value !== '' && value !== null && Number.isFinite(n) ? n : fallback;
}

/**
 * @brief Normalizes the state of a Grbl or Smoothie controller.
 * @param state - the controller state sent by cncjs
 * @return the normalized fields for this controller
 */
function fromGrblLike(state) {
    const status = state.status || {};
    const parser = state.parserstate || {};
    const ov = Array.isArray(status.ov) ? status.ov : [];
    return {
        activeState: status.activeState || ACTIVE_STATE.UNKNOWN,
        // Grbl's sub-state, e.g. 0 for Hold:0 (hold complete) and 1 for Hold:1 (slowing down).
        subState: typeof status.subState === 'number' ? status.subState : null,
        mpos: toPosition(status.mpos),
        wpos: toPosition(status.wpos),
        hasWorkPosition: true,
        modal: { ...parser.modal },
        tool: parser.tool ?? '',
        feedrate: toNumber(parser.feedrate),
        spindle: toNumber(parser.spindle),
        // What the machine is doing now (Grbl's FS: field, overrides included), when reported.
        actualFeedrate: status.feedrate === undefined ? null : toNumber(status.feedrate, null),
        actualSpindle: status.spindle === undefined ? null : toNumber(status.spindle, null),
        // Input pins Grbl reports as triggered (Pn:), e.g. 'P' for the probe; '' when none.
        pins: typeof status.pinState === 'string' ? status.pinState : '',
        overrides: {
            feed: toNumber(ov[0], 100),
            rapid: toNumber(ov[1], 100),
            spindle: toNumber(ov[2], 100)
        }
    };
}

/**
 * @brief Normalizes the state of a Marlin controller, which reports one position and no machine state.
 * @param state - the controller state sent by cncjs
 * @return the normalized fields for this controller
 */
function fromMarlin(state) {
    const pos = toPosition(state.pos);
    return {
        activeState: ACTIVE_STATE.UNKNOWN,
        mpos: pos,
        wpos: { ...pos },
        hasWorkPosition: false,
        modal: { ...state.modal },
        tool: '',
        feedrate: toNumber(state.feedrate),
        spindle: toNumber(state.spindle),
        overrides: {
            feed: toNumber(state.ovF, 100),
            rapid: 100,
            spindle: toNumber(state.ovS, 100)
        }
    };
}

/**
 * @brief Normalizes the state of a TinyG or g2core controller.
 * @param state - the controller state sent by cncjs
 * @return the normalized fields for this controller
 */
function fromTinyG(state) {
    const sr = state.sr || {};
    return {
        activeState: TINYG_STATES[sr.machineState] ?? ACTIVE_STATE.UNKNOWN,
        mpos: toPosition(sr.mpos),
        wpos: toPosition(sr.wpos),
        hasWorkPosition: true,
        modal: { ...sr.modal },
        tool: sr.tool ?? '',
        feedrate: toNumber(sr.feedrate),
        spindle: 0,
        overrides: { feed: 100, rapid: 100, spindle: 100 }
    };
}

/**
 * @brief Converts the state sent with `controller:state` into the shape used by this UI.
 * @param type - controller type as sent by cncjs: 'Grbl', 'Smoothie', 'Marlin' or 'TinyG'
 * @param state - the controller state sent by cncjs
 * @return the normalized state; unknown types give the empty state with only the type set
 */
export function normalizeControllerState(type, state) {
    const raw = state || {};
    let fields;
    switch (type) {
    case 'Grbl':
    case 'Smoothie':
        fields = fromGrblLike(raw);
        break;
    case 'Marlin':
        fields = fromMarlin(raw);
        break;
    case 'TinyG':
        fields = fromTinyG(raw);
        break;
    default:
        fields = {};
    }
    return { ...emptyControllerState(), ...fields, type: type || '' };
}
