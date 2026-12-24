/*
 * The G-code listing on the Run tab: the loaded program, one row per line
 * cncjs streams, colored by how far the job has got (see gcode-list.js).
 *
 * Only the rows in view are in the DOM, so a program of 100,000 lines
 * scrolls as smoothly as a short one. While the job runs the list follows
 * the running line; scrolling by hand stops that, and Follow brings it back.
 */

import { el } from '../dom.js';
import { followIndex, lineState, programLines, scrollFor, visibleRange } from '../gcode-list.js';
import { t } from '../i18n.js';

/** Height of one row in px; .gl-row in app.css has the same. */
export const ROW_HEIGHT = 24;

const MARKS = { done: '✓', running: '▸', sent: '·', error: '✕', pending: '' };
const STATE_WORDS = { done: 'done', running: 'running', sent: 'sent', error: 'error', pending: 'to come' };

/**
 * @brief Creates the listing.
 * @param container - the scrolling element; gets a spacer as its only child
 * @param followButton - the button that turns following back on
 * @return { setProgram(text), update(sender, errors), showLine(index), setShown(shown) }
 */
export function createGcodeListView(container, followButton) {
    const spacer = el('div', { class: 'gl-spacer' });
    container.replaceChildren(spacer);
    let lines = [];
    let sender = { sent: 0, received: 0 };
    let errors = new Map();
    let following = true;
    let shown = false;
    let expectedTop = null;   // scrollTop we set ourselves, to tell it from the operator's scrolling

    /**
     * @brief Draws the rows in view.
     */
    function render() {
        if (!shown) {
            return;
        }
        const { first, last } = visibleRange(container.scrollTop, container.clientHeight, ROW_HEIGHT, lines.length);
        const rows = [];
        for (let i = first; i < last; i++) {
            const line = lines[i];
            const state = lineState(i, sender, errors);
            const error = errors.get(i);
            rows.push(el('div', {
                class: `gl-row ${state}`,
                style: `top: ${i * ROW_HEIGHT}px`,
                title: error ? t('Line {{number}}: {{error}}', { number: line.number, error }) : t('Line {{number}}, {{value}}', { number: line.number, value: STATE_WORDS[state] }),
            },
            el('span', { class: 'gl-mark', 'aria-hidden': 'true' }, MARKS[state]),
            el('span', { class: 'gl-num' }, String(line.number)),
            el('span', { class: 'gl-text' }, line.text),
            ...(error ? [el('span', { class: 'gl-err' }, error)] : [])));
        }
        spacer.replaceChildren(...rows);
    }

    /**
     * @brief Scrolls a line into the followed position, without counting it
     *        as the operator's scrolling.
     * @param index - the line
     */
    function scrollToLine(index) {
        if (index < 0 || !shown) {
            return;
        }
        const top = scrollFor(index, container.clientHeight, ROW_HEIGHT, lines.length);
        if (Math.abs(container.scrollTop - top) >= 1) {
            expectedTop = top;
            container.scrollTop = top;
        }
    }

    /**
     * @brief Turns following on or off and shows the Follow button when off.
     * @param on - true to follow the job
     */
    function setFollowing(on) {
        following = on;
        followButton.hidden = on || followIndex(sender) < 0;
    }

    container.addEventListener('scroll', () => {
        if (expectedTop !== null && Math.abs(container.scrollTop - expectedTop) < 2) {
            expectedTop = null;
        } else if (following) {
            setFollowing(false);
        }
        render();
    }, { passive: true });

    followButton.addEventListener('click', () => {
        setFollowing(true);
        scrollToLine(followIndex(sender));
        render();
    });

    if (typeof globalThis.ResizeObserver === 'function') {
        new globalThis.ResizeObserver(() => {
            if (following) {
                scrollToLine(followIndex(sender));
            }
            render();
        }).observe(container);
    }

    return {
        /**
         * @brief Shows a newly loaded program (or none), from the top.
         * @param text - the program text, or null
         */
        setProgram(text) {
            lines = text ? programLines(text) : [];
            spacer.style.height = `${lines.length * ROW_HEIGHT}px`;
            expectedTop = 0;
            container.scrollTop = 0;
            setFollowing(true);
            render();
        },

        /**
         * @brief Shows how far the job has got.
         * @param status - { sent, received } from sender:status
         * @param errorMap - Map of line index to error text
         */
        update(status, errorMap) {
            sender = { sent: Number(status?.sent) || 0, received: Number(status?.received) || 0 };
            errors = errorMap;
            if (following) {
                scrollToLine(followIndex(sender));
            }
            followButton.hidden = following || followIndex(sender) < 0;
            render();
        },

        /**
         * @brief Brings a line into view (an error), and follows the job from there.
         * @param index - the line
         */
        showLine(index) {
            setFollowing(true);
            scrollToLine(index);
            render();
        },

        /**
         * @brief Tells the list whether it is on screen; hidden it draws nothing.
         * @param value - true when shown
         */
        setShown(value) {
            shown = value;
            if (shown) {
                if (following) {
                    scrollToLine(followIndex(sender));
                }
                render();
            }
        },

        /** @return the number of streamed lines */
        count: () => lines.length,
    };
}
