/*
 * Settings > Probes: the list of probe profiles, and the sheet to add,
 * change and delete one.
 *
 * The profiles live on the cncjs server (probe/store.js). The list is read
 * again each time Settings opens, so changes made on another device show up.
 */

import { $, $$, el } from '../dom.js';
import { PROBE_KINDS, SWITCH_TYPES, defaultProfile, defaultRelease, kindOperations, normalizeProfile } from '../probe/profiles.js';
import { OPERATION_LABELS } from '../probe/operations.js';
import { displayUnit, feedNumber, fromDisplay, lengthNumber, toDisplay, unitText } from '../probe/units.js';
import { t, mark } from '../i18n.js';

const KIND_HINTS = {
    plate: mark('Touches the tool in the spindle: for Z, and for an edge with the plate against the side of the stock.'),
    probe3d: mark('A touch probe in the spindle: Z, edges, corners and bores.'),
    needle: mark('A thin insulated needle for tight spots; works only on metal (conductive) workpieces.'),
};

/** What each number field holds: a length, a feed (per minute) or seconds. */
const FIELD_UNITS = Object.freeze({
    thickness: 'length', wall: 'length', tipDiameter: 'length', search: 'length',
    release: 'length', retract: 'length', fastFeed: 'feed', slowFeed: 'feed', moveFeed: 'feed', pause: 'seconds',
});

/**
 * @brief Shows a field's stored value (mm, mm/min or s) rounded in the display unit.
 * @param key - the field
 * @param value - the stored value
 * @param unit - 'mm' or 'in'
 * @return the text for the field
 */
function fieldText(key, value, unit) {
    switch (FIELD_UNITS[key]) {
    case 'length':
        return lengthNumber(value, unit);
    case 'feed':
        return feedNumber(value, unit);
    default:
        return (Math.round(value * 1000) / 1000).toString();
    }
}

/**
 * @brief Describes a profile in one line for the list.
 * @param profile - a normalized profile
 * @param unit - 'mm' or 'in', the unit to show sizes in
 * @return e.g. 'Touch plate or block · 20 mm thick · Z surface, Edge'
 */
export function describeProfile(profile, unit = 'mm') {
    const u = unitText(unit);
    const size = profile.kind === 'plate'
        ? t('{{thickness}} thick', { thickness: u.len(profile.thickness) })
        : t('tip {{diameter}}', { diameter: u.len(profile.tipDiameter) });
    const ops = profile.operations.map((op) => t(OPERATION_LABELS[op])).join(', ') || t('no operations');
    return `${t(PROBE_KINDS[profile.kind])} · ${size} · ${ops}`;
}

/**
 * @brief Reads the edited values and checks them.
 * @param draft - the profile being edited, with the switches and choices
 * @param text - the typed values by field: thickness, wall, tipDiameter,
 *        fastFeed, slowFeed, search, release, pause, retract, moveFeed
 * @param unit - 'mm' or 'in': lengths and feeds are typed in this unit and
 *        stored in mm (pause stays in seconds)
 * @return { profile, problems }; profile is null when there are problems
 */
export function readProfileForm(draft, text, unit = 'mm') {
    const problems = [];
    const values = {};
    const read = (key, label, { positive = false, needed = true } = {}) => {
        const raw = String(text[key] ?? '').trim().replace(',', '.');
        const n = Number(raw);
        if (!needed) {
            values[key] = draft[key];
            return;
        }
        if (raw === '' || !Number.isFinite(n) || n < 0 || (positive && n === 0)) {
            problems.push(positive ? t('{{field}} must be a number above 0.', { field: label }) : t('{{field}} must be a number of 0 or more.', { field: label }));
            return;
        }
        values[key] = FIELD_UNITS[key] === 'seconds' ? n : fromDisplay(n, unit);
    };
    const plate = draft.kind === 'plate';
    read('thickness', t('Plate thickness'), { needed: plate });
    read('wall', t('Side wall'), { needed: plate });
    read('tipDiameter', t('Tip diameter'), { needed: !plate });
    read('fastFeed', t('Feed'), { positive: true });
    read('search', t('Search distance'), { positive: true });
    read('release', t('Release distance'), { positive: true });
    read('pause', t('Pause'));
    read('retract', t('Retract'));
    read('moveFeed', t('Move feed'), { positive: true, needed: draft.operations.includes('corner') });
    read('slowFeed', t('Slow feed'), { positive: true });
    if (!draft.operations.length) {
        problems.push(t('Choose at least one use.'));
    }
    if (problems.length) {
        return { profile: null, problems };
    }
    return { profile: normalizeProfile({ ...draft, ...values }), problems };
}

/**
 * @brief Connects Settings > Probes.
 * @param options.store - the probe store from createProbeStore()
 * @param options.confirm - the confirmation sheet from createConfirm()
 * @param options.router - the router, to read the profiles again when Settings opens
 * @param options.model - the machine model, for the units to show sizes in
 * @param options.root - the document
 * @return { edit(id), add() } to open the sheet from elsewhere (the Probe tab)
 */
export function mountProbeProfiles({ store, confirm, router, model, root = document }) {
    const list = $('#probe-profiles-list', root);
    const message = $('#probe-profiles-message', root);
    const addButton = $('#probe-profile-add', root);
    const dialog = $('#profile-dialog', root);
    const title = $('#profile-title', root);
    const nameInput = $('#profile-name', root);
    const kindSeg = $('#profile-kind-seg', root);
    const kindHint = $('#profile-kind-hint', root);
    const opsBox = $('#profile-ops', root);
    const inputSeg = $('#profile-input-seg', root);
    const errorBox = $('#profile-error', root);
    const deleteButton = $('#profile-delete', root);
    const saveButton = $('#profile-save', root);
    const inputs = {
        thickness: $('#profile-thickness', root),
        wall: $('#profile-wall', root),
        tipDiameter: $('#profile-tip', root),
        fastFeed: $('#profile-fast-feed', root),
        search: $('#profile-search', root),
        release: $('#profile-release', root),
        pause: $('#profile-pause', root),
        retract: $('#profile-retract', root),
        moveFeed: $('#profile-move-feed', root),
        slowFeed: $('#profile-slow-feed', root),
    };
    const switches = {
        checkContinuity: $('#profile-continuity', root),
        conductiveOnly: $('#profile-conductive', root),
        spindleOff: $('#profile-spindle-off', root),
    };

    let draft = null;     // the profile being edited
    let isNew = false;
    let unit = 'mm';      // the unit the sheet shows, fixed while it is open
    let shown = {};       // the text each field was filled with
    let releaseTyped = false;   // the release distance no longer follows the tip

    /**
     * @brief Returns the machine's units for showing sizes.
     * @return 'mm' or 'in'
     */
    function machineUnit() {
        return displayUnit(model?.get().machine.modal.units);
    }

    /**
     * @brief Shows the list of profiles.
     * @param profiles - the profiles to show
     */
    function renderList(profiles) {
        if (!profiles.length) {
            list.replaceChildren(el('p', { class: 'label', style: 'margin: 0' }, t('No probes set up yet.')));
            return;
        }
        list.replaceChildren(...profiles.map((profile) => el('div', { class: 'probe-profile-row' },
            el('span', { class: 'grow' },
                el('span', { class: 'name' }, profile.name),
                el('span', { class: 'label' }, describeProfile(profile, machineUnit()))),
            el('button', { type: 'button', class: 'btn small', onclick: () => openEditor(profile) }, t('Edit')))));
    }

    /**
     * @brief Shows or hides a message under the list.
     * @param text - the message, or '' to hide it
     */
    function showMessage(text) {
        message.textContent = text;
        message.hidden = !text;
    }

    /**
     * @brief Reads the profiles from the server and shows them.
     */
    async function refresh() {
        try {
            await store.load();
            showMessage('');
        } catch (err) {
            showMessage(t('Could not read the probes from the cncjs server: {{message}}', { message: err.message }));
        }
    }

    /**
     * @brief Shows the parts of the sheet that depend on the kind, the uses and the switches.
     */
    function renderEditor() {
        kindSeg.replaceChildren(...Object.entries(PROBE_KINDS).map(([kind, label]) => el('button', {
            type: 'button',
            'aria-pressed': draft.kind === kind ? 'true' : 'false',
            onclick: () => changeKind(kind),
        }, t(label))));
        kindHint.textContent = t(KIND_HINTS[draft.kind]);
        nameInput.placeholder = t(PROBE_KINDS[draft.kind]);
        opsBox.replaceChildren(...kindOperations(draft.kind).map((op) => el('button', {
            type: 'button',
            class: 'btn small',
            'aria-pressed': draft.operations.includes(op) ? 'true' : 'false',
            onclick: () => {
                draft.operations = draft.operations.includes(op)
                    ? draft.operations.filter((o) => o !== op)
                    : kindOperations(draft.kind).filter((o) => o === op || draft.operations.includes(o));
                renderEditor();
            },
        }, t(OPERATION_LABELS[op]))));
        inputSeg.replaceChildren(...Object.entries(SWITCH_TYPES).map(([value, label]) => el('button', {
            type: 'button',
            'aria-pressed': draft.switchType === value ? 'true' : 'false',
            onclick: () => {
                draft.switchType = value;
                renderEditor();
            },
        }, t(label))));
        for (const [key, button] of Object.entries(switches)) {
            button.setAttribute('aria-checked', draft[key] ? 'true' : 'false');
        }
        for (const node of $$('[data-kinds]', dialog)) {
            node.hidden = !node.dataset.kinds.split(' ').includes(draft.kind);
        }
        for (const node of $$('[data-ops]', dialog)) {
            node.hidden = !draft.operations.includes(node.dataset.ops);
        }
    }

    /**
     * @brief Switches the kind of the profile being edited.
     *
     * A new profile starts over with the typical values of that kind. A
     * saved one keeps its typed values, so switching back and forth loses
     * nothing; its uses become everything the new kind can do.
     *
     * @param kind - a key of PROBE_KINDS
     */
    function changeKind(kind) {
        if (kind === draft.kind) {
            return;
        }
        if (isNew) {
            draft = { ...defaultProfile(kind), id: draft.id };
            fillInputs();
        } else {
            draft.kind = kind;
            draft.operations = kindOperations(kind);
        }
        renderEditor();
    }

    /**
     * @brief Puts the draft's values into the number fields, in the sheet's unit.
     */
    function fillInputs() {
        for (const [key, input] of Object.entries(inputs)) {
            input.value = fieldText(key, draft[key], unit);
            shown[key] = input.value;
        }
        releaseTyped = draft.release !== defaultRelease(draft.kind, draft.tipDiameter);
    }

    /**
     * @brief Returns what a field holds, for readProfileForm(): what was
     *        typed, or the exact stored value for a field left as shown,
     *        so rounding for the display doesn't change it.
     * @param key - the field
     * @return the text in the sheet's unit
     */
    function fieldValue(key) {
        const input = inputs[key];
        if (input.value !== shown[key]) {
            return input.value;
        }
        return FIELD_UNITS[key] === 'seconds' ? String(draft[key]) : String(toDisplay(draft[key], unit));
    }

    /**
     * @brief Opens the sheet for a profile.
     * @param profile - the profile to change, or null for a new one
     */
    function openEditor(profile) {
        isNew = !profile;
        draft = { ...(profile || defaultProfile('plate')) };
        unit = machineUnit();
        for (const node of $$('[data-unit]', dialog)) {
            node.textContent = node.dataset.unit === 'feed' ? `${unit}/min` : unit;
        }
        title.textContent = isNew ? t('Add a probe') : t('Change probe');
        nameInput.value = isNew ? '' : draft.name;
        fillInputs();
        deleteButton.hidden = isNew;
        errorBox.hidden = true;
        renderEditor();
        dialog.showModal();
        nameInput.focus();
    }

    /**
     * @brief Checks and saves the profile being edited, then closes the sheet.
     */
    async function save() {
        draft.name = nameInput.value;
        const text = Object.fromEntries(Object.keys(inputs).map((key) => [key, fieldValue(key)]));
        const { profile, problems } = readProfileForm(draft, text, unit);
        if (!profile) {
            errorBox.textContent = problems.join(' ');
            errorBox.hidden = false;
            return;
        }
        saveButton.disabled = true;
        try {
            await store.save(profile);
            dialog.close('saved');
        } catch (err) {
            errorBox.textContent = t('Could not save on the cncjs server: {{message}}', { message: err.message });
            errorBox.hidden = false;
        } finally {
            saveButton.disabled = false;
        }
    }

    for (const [key, button] of Object.entries(switches)) {
        button.addEventListener('click', () => {
            draft[key] = !draft[key];
            renderEditor();
        });
    }
    // Until the release distance is typed, it follows the tip diameter (3D probe).
    inputs.release.addEventListener('input', () => {
        releaseTyped = true;
    });
    inputs.tipDiameter.addEventListener('input', () => {
        const tip = Number(inputs.tipDiameter.value.replace(',', '.'));
        if (!releaseTyped && Number.isFinite(tip)) {
            draft.release = defaultRelease(draft.kind, fromDisplay(tip, unit));
            inputs.release.value = fieldText('release', draft.release, unit);
            shown.release = inputs.release.value;
        }
    });
    saveButton.addEventListener('click', save);
    deleteButton.addEventListener('click', async () => {
        const ok = await confirm.ask({
            title: t('Delete {{name}}?', { name: draft.name }),
            message: t('The probe is removed for every device. Saved probing settings that use it stop working.'),
            confirmLabel: t('Delete'),
        });
        if (!ok) {
            return;
        }
        try {
            await store.remove(draft.id);
            dialog.close('deleted');
        } catch (err) {
            errorBox.textContent = t('Could not delete on the cncjs server: {{message}}', { message: err.message });
            errorBox.hidden = false;
        }
    });
    addButton.addEventListener('click', () => openEditor(null));
    // A tap on the backdrop lands on the dialog element itself.
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) {
            dialog.close('cancel');
        }
    });

    store.subscribe(renderList);
    renderList(store.get().profiles);
    let listUnit = machineUnit();
    model?.subscribe(['machine'], () => {
        if (machineUnit() !== listUnit) {
            listUnit = machineUnit();
            renderList(store.get().profiles);
        }
    });
    router.subscribe(({ panels }) => {
        if (panels.includes('settings')) {
            refresh();
        }
    });
    refresh();

    return {
        /**
         * @brief Opens the sheet for an existing profile.
         * @param id - the profile's id
         */
        edit(id) {
            const profile = store.get().profiles.find((p) => p.id === id);
            if (profile) {
                openEditor(profile);
            }
        },
        /**
         * @brief Opens the sheet for a new profile.
         */
        add() {
            openEditor(null);
        },
    };
}
