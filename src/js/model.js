/*
 * The machine model: the one place that holds what is known about the cncjs
 * server, the serial connection and the machine. The connection adapter
 * writes to it; views subscribe to the slices they show.
 *
 * Slices:
 *   server      Socket.IO link to cncjs: status, controllers it supports, configured ports and baud rates
 *   connection  serial port: status ('closed', 'opening', 'open', 'restoring'), port, baudrate, controllerType, lost, error
 *   ports       serial ports reported by cncjs: [{ port, manufacturer, inuse }]
 *   machine     normalized controller state (see controller-state.js)
 *   settings    raw controller settings sent with `controller:settings`
 *   workflow    { state: 'idle' | 'running' | 'paused' }
 *   sender      G-code sender progress sent with `sender:status`
 *   gcode       loaded program: { loaded, name, text }
 *   messages    controller console lines: [{ id, dir: 'in' | 'out' | 'note', text }]
 *               ('note' marks lines this device adds, e.g. which macro ran)
 */

import { emptyControllerState } from './controller-state.js';
import { t } from './i18n.js';

export const MAX_MESSAGES = 500;

/**
 * @brief Returns the initial state of every slice.
 * @return a fresh state object
 */
export function initialState() {
    return {
        server: { status: 'connecting', reason: '', controllers: [], baudrates: [], configuredPorts: [] },
        connection: { status: 'closed', port: '', baudrate: 0, controllerType: '', lost: false, error: '' },
        ports: [],
        machine: emptyControllerState(),
        settings: {},
        workflow: { state: 'idle' },
        sender: { total: 0, sent: 0, received: 0, elapsedTime: 0, remainingTime: 0, hold: false, name: '' },
        gcode: { loaded: false, name: '', text: '' },
        messages: []
    };
}

/**
 * @brief Creates a machine model.
 * @return an object with get(), set(), patch(), addMessage(), resetMachine() and subscribe()
 */
export function createModel() {
    const state = initialState();
    const listeners = new Set();
    let nextMessageId = 1;

    /**
     * @brief Calls every listener interested in the changed slice.
     * @param slice - name of the slice that changed
     */
    function notify(slice) {
        for (const entry of [...listeners]) {
            if (!entry.slices || entry.slices.includes(slice)) {
                entry.listener(state[slice], slice, state);
            }
        }
    }

    return {
        /**
         * @brief Returns the current state; treat it as read-only.
         * @return the state object
         */
        get() {
            return state;
        },

        /**
         * @brief Replaces a slice.
         * @param slice - slice name
         * @param value - the new value
         */
        set(slice, value) {
            if (!(slice in state)) {
                throw new Error(t('Unknown model slice: {{slice}}', { slice }));
            }
            state[slice] = value;
            notify(slice);
        },

        /**
         * @brief Merges fields into an object slice.
         * @param slice - slice name
         * @param fields - fields to merge into the slice
         */
        patch(slice, fields) {
            if (!(slice in state)) {
                throw new Error(t('Unknown model slice: {{slice}}', { slice }));
            }
            state[slice] = { ...state[slice], ...fields };
            notify(slice);
        },

        /**
         * @brief Appends a console line, dropping the oldest lines beyond MAX_MESSAGES.
         * @param dir - 'in' for lines from the controller, 'out' for lines sent to it
         * @param text - the line without its line ending
         */
        addMessage(dir, text) {
            const messages = state.messages.concat({ id: nextMessageId++, dir, text });
            state.messages = messages.length > MAX_MESSAGES ? messages.slice(-MAX_MESSAGES) : messages;
            notify('messages');
        },

        /**
         * @brief Clears everything that belongs to a serial connection, after it closes.
         */
        resetMachine() {
            const fresh = initialState();
            for (const slice of ['machine', 'settings', 'workflow', 'sender', 'gcode']) {
                state[slice] = fresh[slice];
                notify(slice);
            }
        },

        /**
         * @brief Registers a listener for changes.
         * @param slices - slice names to listen to, or null for all
         * @param listener - called as listener(sliceValue, sliceName, state)
         * @return a function that removes the listener
         */
        subscribe(slices, listener) {
            const entry = { slices, listener };
            listeners.add(entry);
            return () => listeners.delete(entry);
        }
    };
}
