/*
 * The choices on the Probe tab (probe, operation, edge or corner, sizes,
 * work offset, whether to set the origin), kept per device so they are
 * still there after a reload.
 *
 * The saved copy comes from localStorage and may be from an older version
 * or edited by hand, so every field is checked and falls back to its
 * default when it doesn't fit.
 *
 * Kept free of the DOM so it can be unit tested.
 */

import { CORNERS, EDGES } from './operations.js';
import { OPERATIONS } from './profiles.js';

const BORE_AXES = ['X', 'Y', 'XY'];
const WORK_OFFSETS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'];

/** The choices on a device that has none saved. Sizes in mm. */
export const DEFAULT_JOB = Object.freeze({
    profileId: '',
    operation: 'z',
    edge: 'left',
    corner: 'front-left',
    inside: false,
    offset: 10,
    axes: 'XY',
    diameter: 20,
    pocketSize: 40,
    toolDiameter: 6,
    // '' uses the active work offset.
    wcs: '',
    setOrigin: Object.freeze({ z: true, edge: true, corner: true, bore: false }),
});

/**
 * @brief Checks saved choices and fills in defaults for what doesn't fit.
 * @param saved - the saved choices, or anything else
 * @return a new job object with every field valid
 */
export function normalizeJob(saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
    const size = (value, fallback) => (typeof value === 'number' && value > 0 && Number.isFinite(value) ? value : fallback);
    const setOrigin = { ...DEFAULT_JOB.setOrigin };
    for (const op of OPERATIONS) {
        if (typeof s.setOrigin?.[op] === 'boolean') {
            setOrigin[op] = s.setOrigin[op];
        }
    }
    return {
        profileId: typeof s.profileId === 'string' ? s.profileId : DEFAULT_JOB.profileId,
        operation: pick(s.operation, OPERATIONS, DEFAULT_JOB.operation),
        edge: pick(s.edge, Object.keys(EDGES), DEFAULT_JOB.edge),
        corner: pick(s.corner, Object.keys(CORNERS), DEFAULT_JOB.corner),
        inside: typeof s.inside === 'boolean' ? s.inside : DEFAULT_JOB.inside,
        offset: size(s.offset, DEFAULT_JOB.offset),
        axes: pick(s.axes, BORE_AXES, DEFAULT_JOB.axes),
        diameter: size(s.diameter, DEFAULT_JOB.diameter),
        pocketSize: size(s.pocketSize, DEFAULT_JOB.pocketSize),
        toolDiameter: size(s.toolDiameter, DEFAULT_JOB.toolDiameter),
        wcs: pick(s.wcs, ['', ...WORK_OFFSETS], DEFAULT_JOB.wcs),
        setOrigin,
    };
}
