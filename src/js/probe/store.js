/*
 * Keeps the probe profiles on the cncjs server, in .cncrc under
 * state.probe, through /api/state. Every device sees the same profiles.
 *
 * Kept free of the DOM so it can be unit tested with a fake API.
 *
 * Two devices may edit at the same time, so a change is never written from
 * the copy this device loaded earlier: each save or delete reads the stored
 * list again, changes only the one profile, and writes the result.
 */

import { normalizeProfile, readProbeState, PROFILES_STATE_KEY, SCHEMA_VERSION } from './profiles.js';

const STATE_PATH = `/api/state?key=${PROFILES_STATE_KEY}`;

/**
 * @brief Puts a profile into a list, replacing the one with the same id.
 * @param profiles - the current profiles
 * @param profile - the new or changed profile
 * @return a new list; a new profile goes to the end
 */
export function upsertProfile(profiles, profile) {
    const index = profiles.findIndex((p) => p.id === profile.id);
    if (index < 0) {
        return [...profiles, profile];
    }
    return profiles.map((p, i) => (i === index ? profile : p));
}

/**
 * @brief Takes a profile out of a list.
 * @param profiles - the current profiles
 * @param id - the id of the profile to remove
 * @return a new list without it
 */
export function removeProfile(profiles, id) {
    return profiles.filter((p) => p.id !== id);
}

/**
 * @brief Makes the store for probe profiles.
 * @param options.api - (path, options) => Promise, an authenticated apiRequest
 * @return { load(), get(), subscribe(fn), save(profile), remove(id) }; load,
 *         save and remove resolve to the profiles and reject with the server's
 *         error
 */
export function createProbeStore({ api }) {
    let profiles = [];
    let loaded = false;
    const listeners = new Set();

    const notify = () => {
        for (const fn of listeners) {
            fn(profiles);
        }
    };

    /**
     * @brief Reads the stored profiles from the server.
     * @return the profiles; an empty list when none were ever saved
     */
    async function fetchProfiles() {
        try {
            return readProbeState(await api(STATE_PATH)).profiles;
        } catch (err) {
            if (err.status === 404) {
                return [];
            }
            throw err;
        }
    }

    /**
     * @brief Writes a list and makes it the current one.
     * @param next - the profiles to store
     * @return the profiles
     */
    async function write(next) {
        await api(STATE_PATH, { method: 'POST', json: { version: SCHEMA_VERSION, profiles: next } });
        profiles = next;
        loaded = true;
        notify();
        return profiles;
    }

    return {
        /**
         * @brief Loads the profiles from the server.
         * @return a promise of the profiles
         */
        async load() {
            profiles = await fetchProfiles();
            loaded = true;
            notify();
            return profiles;
        },

        /**
         * @brief Returns the profiles loaded last.
         * @return the profiles, and whether they were loaded at all
         */
        get() {
            return { profiles, loaded };
        },

        /**
         * @brief Calls a function whenever the profiles change.
         * @param fn - called with the profiles
         * @return a function that stops the calls
         */
        subscribe(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },

        /**
         * @brief Adds or changes one profile on the server.
         * @param profile - the profile, normalized here
         * @return a promise of the profiles
         */
        async save(profile) {
            return write(upsertProfile(await fetchProfiles(), normalizeProfile(profile)));
        },

        /**
         * @brief Deletes one profile on the server.
         * @param id - the profile's id
         * @return a promise of the profiles
         */
        async remove(id) {
            return write(removeProfile(await fetchProfiles(), id));
        },
    };
}
