/*
 * A slider that moves only when its knob is dragged.
 *
 * A native range input jumps to wherever the track is touched, so brushing
 * it while scrolling could change an override mid-cut. Here a touch on the
 * track does nothing; the knob has to be grabbed. The value is reported
 * while dragging (onInput) and once on release (onCommit), which is when
 * commands go out. Arrow keys, Page Up/Down, Home and End work too and
 * commit at once.
 */

import { el } from '../dom.js';

/**
 * @brief Builds a drag-only slider.
 * @param options.label - accessible name, e.g. 'Feed override'
 * @param options.min - lowest value
 * @param options.max - highest value
 * @param options.step - value step
 * @param options.mark - a value to mark on the track (e.g. 100), or null
 * @param options.format - (value) => text for screen readers
 * @param options.onInput - called with the value while dragging
 * @param options.onCommit - called with the value on release or a key press
 * @return { element, setValue(value), setDisabled(disabled), dragging() }
 */
export function createDragSlider({ label, min, max, step, mark = null, format = String, onInput = () => {}, onCommit = () => {} }) {
    const fill = el('div', { class: 'drag-fill' });
    const thumb = el('div', { class: 'drag-thumb', 'aria-hidden': 'true' });
    const track = el('div', { class: 'drag-track' }, fill,
        mark === null ? null : el('div', { class: 'drag-mark', style: `left: ${((mark - min) / (max - min)) * 100}%` }),
        thumb);
    const element = el('div', {
        class: 'drag-slider',
        role: 'slider',
        tabindex: '0',
        'aria-label': label,
        'aria-valuemin': String(min),
        'aria-valuemax': String(max)
    }, track);

    let value = min;
    let disabled = false;
    let drag = null; // { pointerId, start } while the knob is held

    const clamp = (v) => Math.min(max, Math.max(min, Math.round(v / step) * step));

    /**
     * @brief Moves the knob and fill to a value.
     * @param v - the value
     */
    function show(v) {
        const percent = ((v - min) / (max - min)) * 100;
        thumb.style.left = `${percent}%`;
        fill.style.width = `${percent}%`;
        element.setAttribute('aria-valuenow', String(v));
        element.setAttribute('aria-valuetext', format(v));
    }

    /**
     * @brief Works out the value under a pointer position.
     * @param clientX - the pointer's x position
     * @return the value
     */
    function valueAt(clientX) {
        const box = track.getBoundingClientRect();
        return clamp(min + ((clientX - box.left) / box.width) * (max - min));
    }

    thumb.addEventListener('pointerdown', (event) => {
        if (disabled || drag) {
            return;
        }
        event.preventDefault();
        thumb.setPointerCapture(event.pointerId);
        drag = { pointerId: event.pointerId, start: value };
        element.classList.add('dragging');
    });
    thumb.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        const next = valueAt(event.clientX);
        if (next !== value) {
            value = next;
            show(value);
            onInput(value);
        }
    });
    const finish = (commit) => (event) => {
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        const { start } = drag;
        drag = null;
        element.classList.remove('dragging');
        if (commit && value !== start) {
            onCommit(value);
        } else if (!commit) {
            value = start;
            show(value);
            onInput(value);
        }
    };
    thumb.addEventListener('pointerup', finish(true));
    thumb.addEventListener('pointercancel', finish(false));

    element.addEventListener('keydown', (event) => {
        if (disabled) {
            return;
        }
        const moves = {
            ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step,
            PageDown: -step * 4, PageUp: step * 4, Home: -Infinity, End: Infinity
        };
        if (!(event.key in moves)) {
            return;
        }
        event.preventDefault();
        const next = clamp(Math.min(max, Math.max(min, value + moves[event.key])));
        if (next !== value) {
            value = next;
            show(value);
            onInput(value);
            onCommit(value);
        }
    });

    show(value);
    return {
        element,
        /**
         * @brief Shows a value from outside (e.g. a status report); ignored while the knob is held.
         * @param v - the value
         */
        setValue(v) {
            if (drag) {
                return;
            }
            value = clamp(v);
            show(value);
        },
        /**
         * @brief Enables or disables the slider.
         * @param flag - true to disable
         */
        setDisabled(flag) {
            disabled = !!flag;
            element.setAttribute('aria-disabled', disabled ? 'true' : 'false');
            element.tabIndex = disabled ? -1 : 0;
        },
        /**
         * @brief Tells whether the knob is being dragged.
         * @return true while held
         */
        dragging() {
            return drag !== null;
        }
    };
}
