/*
 * Probe profiles: one physical probe described once, so that a probing run
 * only asks about the job (which edge, which corner, how far).
 *
 * Kept free of the DOM so it can be unit tested. Profiles are stored on the
 * cncjs server in .cncrc through /api/state (key PROFILES_STATE_KEY), so
 * every device sees the same probes. The schema carries a version so it can
 * move to its own .cncrc key later, when the cncjs Probe widget reads it too.
 *
 * All lengths are in millimeters, feeds in mm/min, whatever units the
 * controller is in.
 */

import { t, mark } from '../i18n.js';

/** Version of the stored data; raise it when the shape changes. */
export const SCHEMA_VERSION = 1;

/** Where the profiles live in the cncjs state (.cncrc "state"). */
export const PROFILES_STATE_KEY = 'probe';

/** The kinds of probe and what each one is. */
export const PROBE_KINDS = Object.freeze({
    plate: mark('Touch plate or block'),
    probe3d: mark('3D touch probe'),
    needle: mark('Conductive needle'),
});

/** Probing operations, in the order the wizard lists them. */
export const OPERATIONS = Object.freeze(['z', 'edge', 'corner', 'bore']);

/**
 * Operations each kind can do. A plate touches the tool, so it can give Z
 * and, standing against a side of the stock, an edge; it can't reach into a
 * corner or a hole.
 */
const KIND_OPERATIONS = Object.freeze({
    plate: ['z', 'edge'],
    probe3d: ['z', 'edge', 'corner', 'bore'],
    needle: ['z', 'edge', 'corner', 'bore'],
});

/** How much further than the release distance the slow pass looks, mm. */
export const SLOW_SEARCH_MARGIN = 1;

/** Values a new profile starts with. */
const DEFAULTS = Object.freeze({
    name: '',
    kind: 'plate',
    thickness: 0,         // plate: height of the surface the tool touches, for Z
    wall: 0,              // plate: wall between the touched face and the stock, for an edge
    tipDiameter: 0,       // 3D probe and needle: effective tip diameter; a plate uses the tool's
    fastFeed: 100,
    slowFeed: 25,         // the second, measuring pass
    search: 15,           // how far the first pass looks for contact
    release: 1,           // back-off between the passes: just enough to free the probe
    pause: 0.5,           // seconds to wait after the back-off, before the measuring pass
    retract: 5,           // how far to move away after the measurement
    moveFeed: 500,        // feed for moves at probing depth (corner), so a touch is slow
    checkContinuity: false,
    conductiveOnly: false,
    spindleOff: true,
    switchType: 'NO',     // 'NO' normally open, 'NC' normally closed; recorded, checked against $6 later
});

/** Switch types of a probe. */
export const SWITCH_TYPES = Object.freeze({
    NO: mark('Normally open'),
    NC: mark('Normally closed'),
});

/**
 * @brief Returns the operations a kind of probe can do.
 * @param kind - a key of PROBE_KINDS
 * @return the operation names, empty for an unknown kind
 */
export function kindOperations(kind) {
    return [...(KIND_OPERATIONS[kind] || [])];
}

/**
 * @brief Makes a complete profile from stored or edited values.
 *
 * Unknown keys are dropped and missing or invalid values take the defaults,
 * so a profile saved by an older version still works. The operations are
 * limited to what the kind can do.
 *
 * @param value - a stored profile, or a partial one
 * @return the profile
 */
export function normalizeProfile(value = {}) {
    const kind = Object.hasOwn(PROBE_KINDS, value.kind) ? value.kind : DEFAULTS.kind;
    const number = (key, min) => {
        const n = Number(value[key]);
        return Number.isFinite(n) && n >= min ? n : DEFAULTS[key];
    };
    const flag = (key) => (typeof value[key] === 'boolean' ? value[key] : DEFAULTS[key]);
    const tipDiameter = number('tipDiameter', 0);
    const release = Number(value.release);
    const possible = kindOperations(kind);
    const operations = Array.isArray(value.operations)
        ? possible.filter((op) => value.operations.includes(op))
        : possible;
    return {
        id: typeof value.id === 'string' && value.id ? value.id : newProfileId(),
        name: String(value.name ?? '').trim() || t(PROBE_KINDS[kind]),
        kind,
        operations,
        thickness: number('thickness', 0),
        wall: number('wall', 0),
        tipDiameter,
        fastFeed: number('fastFeed', 0.001),
        slowFeed: number('slowFeed', 0.001),
        search: number('search', 0.001),
        release: Number.isFinite(release) && release > 0 ? release : defaultRelease(kind, tipDiameter),
        pause: number('pause', 0),
        retract: number('retract', 0),
        moveFeed: number('moveFeed', 0.001),
        checkContinuity: flag('checkContinuity'),
        conductiveOnly: flag('conductiveOnly'),
        spindleOff: flag('spindleOff'),
        switchType: Object.hasOwn(SWITCH_TYPES, value.switchType) ? value.switchType : DEFAULTS.switchType,
    };
}

/**
 * @brief Returns the usual release distance for a probe.
 *
 * A 3D probe needs to move back about three quarters of its tip diameter to
 * free the stylus; a plate or needle switch frees within a millimeter.
 *
 * @param kind - a key of PROBE_KINDS
 * @param tipDiameter - the effective tip diameter, mm
 * @return the release distance in mm
 */
export function defaultRelease(kind, tipDiameter) {
    return kind === 'probe3d' && tipDiameter > 0 ? Math.round(tipDiameter * 0.75 * 100) / 100 : DEFAULTS.release;
}

/**
 * @brief Makes the profile a new user starts with, for each kind.
 * @param kind - a key of PROBE_KINDS
 * @return a profile with values typical for that kind
 */
export function defaultProfile(kind) {
    const typical = {
        // A rigid plate has no give, so its first touch is slower than a 3D probe's.
        plate: { checkContinuity: true, thickness: 20, fastFeed: 50, retract: 10 },
        probe3d: { tipDiameter: 2, slowFeed: 20 },
        needle: { tipDiameter: 1, conductiveOnly: true, checkContinuity: true },
    };
    return normalizeProfile({ kind, ...typical[kind] });
}

/**
 * @brief Reads the stored probe data from the cncjs state.
 * @param stored - the value of the state key, or undefined when never saved
 * @return { version, profiles }, with every profile complete
 */
export function readProbeState(stored) {
    const profiles = Array.isArray(stored?.profiles) ? stored.profiles.map(normalizeProfile) : [];
    return { version: SCHEMA_VERSION, profiles };
}

/**
 * @brief Makes a short, unique enough id for a new profile.
 * @return the id, e.g. 'p-lx3k9a-4f2'
 */
export function newProfileId() {
    return `p-${Date.now().toString(36)}-${Math.floor(Math.random() * 0x1000).toString(16)}`;
}

/**
 * @brief Tells whether a profile can do an operation.
 * @param profile - a normalized profile
 * @param operation - a name from OPERATIONS
 * @return true when the kind allows it and the user left it on
 */
export function canDo(profile, operation) {
    return Boolean(profile) && profile.operations.includes(operation);
}
