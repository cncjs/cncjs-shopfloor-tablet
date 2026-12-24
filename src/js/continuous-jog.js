/*
 * Continuous jog (press and hold) on Grbl, made of short pieces.
 *
 * One long jog toward the end of travel would keep going if the release
 * never reached the machine (Wi-Fi gone, tablet asleep). So while a button
 * is held, the tablet sends short $J jogs of PIECE_SECONDS of travel each
 * and keeps at most MAX_AHEAD_SECONDS queued. Grbl chains them into one
 * smooth move. When the tablet goes quiet, the machine stops after what is
 * queued: at most MAX_AHEAD_SECONDS of travel at the jog feed.
 *
 * The pieces are written straight to the controller (writeln), not through
 * the cncjs feeder: lines waiting in the server's feeder would still be
 * sent after the tablet dropped. Letting go sends Grbl's jog cancel (0x85),
 * which stops at once and drops what is queued.
 *
 * Kept free of the DOM; the clock and timer are passed in, so it can be
 * unit tested.
 */

import { jogCommands } from './jog.js';

/** Travel time of one piece, s. */
export const PIECE_SECONDS = 0.25;

/** At most this much travel time is queued in the controller, s. */
export const MAX_AHEAD_SECONDS = 0.5;

/** How long a press must last before it jogs continuously, ms. */
export const HOLD_DELAY_MS = 400;

/** How often the queue is topped up while held, ms. */
export const TICK_MS = 50;

/**
 * @brief Builds one piece: the move scaled so its path is PIECE_SECONDS at the feed.
 * @param direction - signs per axis, e.g. { X: 1, Y: -1 }
 * @param options.feedMm - linear jog feed, mm/min
 * @param options.feedDeg - rotary jog feed, degrees/min (a move of rotary axes only)
 * @param options.rotaryOnly - whether the move is rotary axes only
 * @return the $J line
 */
export function pieceCommand(direction, { feedMm, feedDeg, rotaryOnly }) {
    const axes = Object.entries(direction).filter(([, sign]) => sign);
    const feed = rotaryOnly ? feedDeg : feedMm;
    const length = feed / 60 * PIECE_SECONDS;
    // Diagonals: the path, not each axis, covers `length`.
    const scale = length / Math.sqrt(axes.length || 1);
    const move = Object.fromEntries(axes.map(([axis, sign]) => [axis, Math.sign(sign) * scale]));
    return jogCommands('Grbl', move, { units: 'mm', feedMm, feedDeg })[0];
}

/**
 * @brief Creates the continuous jog controller.
 * @param options.write - sends one line straight to the controller
 * @param options.cancel - sends the jog cancel
 * @param options.now - the clock, ms
 * @param options.setInterval - starts the top-up timer
 * @param options.clearInterval - stops it
 * @return { start(direction, feeds), stop(), active() }
 */
export function createContinuousJog({
    write, cancel,
    now = () => Date.now(),
    setInterval: startTimer = globalThis.setInterval.bind(globalThis),
    clearInterval: stopTimer = globalThis.clearInterval.bind(globalThis),
}) {
    let timer = null;
    let line = '';
    let queuedUntil = 0;   // when the pieces sent so far will have run, ms

    /**
     * @brief Sends pieces until MAX_AHEAD_SECONDS of travel is queued.
     */
    function topUp() {
        const t = now();
        queuedUntil = Math.max(queuedUntil, t);
        while (queuedUntil - t < MAX_AHEAD_SECONDS * 1000) {
            write(line);
            queuedUntil += PIECE_SECONDS * 1000;
        }
    }

    return {
        /**
         * @brief Starts jogging in a direction until stop().
         * @param direction - signs per axis, e.g. { X: 1 }
         * @param feeds - { feedMm, feedDeg, rotaryOnly }
         */
        start(direction, feeds) {
            if (timer !== null) {
                return;
            }
            line = pieceCommand(direction, feeds);
            queuedUntil = 0;
            topUp();
            timer = startTimer(topUp, TICK_MS);
        },

        /**
         * @brief Stops sending and cancels the jog.
         */
        stop() {
            if (timer === null) {
                return;
            }
            stopTimer(timer);
            timer = null;
            cancel();
        },

        /** @return true while jogging */
        active: () => timer !== null,
    };
}
