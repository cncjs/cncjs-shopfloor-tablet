/*
 * Files panel: browse the cncjs watch folder, load and unload a program,
 * and upload a file from this device.
 *
 * The folder is read when the panel is shown and when Refresh is tapped;
 * cncjs does not announce changes. Tapping a file selects it and shows its
 * Load button; after loading, the panel switches to the Run tab (Machine on
 * a tablet).
 *
 * Subfolders of the watch folder can be opened and loaded from; cncjs can't
 * write into them, so uploads go to the top. Several files can be uploaded
 * at once; they go one after another. The folder last open is kept
 * on this device and opened again next time, if it is still there.
 */

import { $, el } from '../dom.js';
import {
    joinPath, parentPath, pathCrumbs, arrangeEntries, formatSize, formatDate, loadAvailability,
    planUploads, listNames
} from '../files.js';
import { t } from '../i18n.js';

const FOLDER_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const FILE_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/></svg>';

/**
 * @brief Makes an element from a trusted SVG string (the icons above).
 * @param markup - SVG source
 * @return the element
 */
function icon(markup) {
    const holder = document.createElement('span');
    holder.className = 'list-icon';
    holder.innerHTML = markup;
    return holder;
}

/**
 * @brief Connects the Files panel.
 * @param options.model - the machine model
 * @param options.connection - the cncjs connection
 * @param options.settings - the settings store (filesSort, filesFolder)
 * @param options.router - the router, to load the folder when the panel shows and to switch tabs after loading
 * @param options.confirm - the confirmation sheet, for replacing a file on upload
 * @param options.api - (path, options) => Promise, an authenticated apiRequest
 * @param options.root - the document
 */
export function mountFilesPanel({ model, connection, settings, router, confirm, api, root = document }) {
    const upButton = $('#files-up', root);
    const pathLabel = $('#files-path', root);
    const refreshButton = $('#files-refresh', root);
    const uploadInput = $('#files-upload', root);
    const uploadLabel = $('#files-upload-label', root);
    const filterInput = $('#files-filter', root);
    const sortSeg = $('#files-sort', root);
    const loadedRow = $('#files-loaded', root);
    const loadedName = $('#files-loaded-name', root);
    const unloadButton = $('#files-unload', root);
    const message = $('#files-message', root);
    const list = $('#files-list', root);
    const note = $('#files-note', root);

    let folder = settings.get().filesFolder || '';
    // The remembered folder is checked once, the first time it is read.
    let checkFolder = folder !== '';
    let entries = [];
    let selected = '';
    let state = 'idle'; // 'idle' | 'loading' | 'error' | 'unconfigured'
    let errorText = '';
    let request = 0;
    let wasShown = false;
    let uploading = false;
    // Files uploaded in the last seconds that cncjs may not list yet: name → { size, until }.
    const recentUploads = new Map();
    let recheckTimer = 0;

    /**
     * @brief Shows a status line under the loaded file, or hides it.
     * @param text - the text, '' to hide
     * @param tone - '' or 'danger'
     */
    function say(text, tone = '') {
        message.hidden = !text;
        message.textContent = text;
        message.style.color = tone === 'danger' ? 'var(--danger)' : '';
    }

    /** How often and how long to read the folder again after an upload, ms. */
    const UPLOAD_RECHECK = 1000;
    const UPLOAD_RECHECK_FOR = 10000;

    /**
     * @brief Reads the current folder from cncjs.
     *
     * cncjs lists the folder from its file watcher, which polls about every
     * 5 s, so a file just uploaded may not be listed yet. Recent uploads are
     * shown anyway, from what the tablet knows, and the folder is read again
     * every second until cncjs lists them (at most 10 s after the upload).
     */
    async function refresh() {
        const id = ++request;
        state = 'loading';
        renderList();
        try {
            const status = await api('/api/watch/status');
            if (id !== request) {
                return;
            }
            if (status && status.configured === false) {
                state = 'unconfigured';
                entries = [];
                renderList();
                return;
            }
            if (checkFolder) {
                checkFolder = false;
                // cncjs lists a missing folder as empty, so look for it in the folder above.
                const above = await api('/api/watch/files', { method: 'POST', json: { path: parentPath(folder) } });
                const name = folder.slice(folder.lastIndexOf('/') + 1);
                if (id !== request) {
                    return;
                }
                if (!(above?.files || []).some((entry) => entry.type === 'd' && entry.name === name)) {
                    const gone = folder;
                    openFolder('');
                    say(t('{{folder}} is no longer in the watch folder; showing the top.', { folder: gone }));
                    return;
                }
            }
            const result = await api('/api/watch/files', { method: 'POST', json: { path: folder } });
            if (id !== request) {
                return;
            }
            entries = Array.isArray(result?.files) ? result.files : [];
            state = 'idle';
            if (folder === '') {
                addRecentUploads();
            }
        } catch (err) {
            if (id !== request) {
                return;
            }
            state = 'error';
            errorText = err.message || t('The folder could not be read.');
            entries = [];
        }
        renderList();
    }

    /**
     * @brief Shows recent uploads cncjs doesn't list yet, and reads again later.
     */
    function addRecentUploads() {
        const now = Date.now();
        for (const [name, { until }] of recentUploads) {
            if (now >= until || entries.some((entry) => entry.type === 'f' && entry.name === name)) {
                recentUploads.delete(name);
            }
        }
        entries = [...entries, ...[...recentUploads].map(([name, { size }]) => ({ type: 'f', name, size, mtime: now }))];
        root.defaultView.clearTimeout(recheckTimer);
        if (recentUploads.size > 0) {
            recheckTimer = root.defaultView.setTimeout(() => {
                if (folder === '' && wasShown) {
                    refresh();
                }
            }, UPLOAD_RECHECK);
        }
    }

    /**
     * @brief Opens another folder.
     * @param path - the folder, relative to the watch folder
     */
    function openFolder(path) {
        say('');
        folder = path;
        selected = '';
        filterInput.value = '';
        if (settings.get().filesFolder !== path) {
            settings.update({ filesFolder: path });
        }
        renderHead();
        refresh();
    }

    /**
     * @brief Loads a file into cncjs and switches to the Run tab.
     * @param path - the file, relative to the watch folder
     */
    function load(path) {
        const { connection: conn, workflow } = model.get();
        if (!loadAvailability({ connected: conn.status === 'open', workflow: workflow.state }).canLoad) {
            return;
        }
        say(t('Loading {{path}}…', { path }));
        connection.command('watchdir:load', path, (err) => {
            if (err) {
                say(err.message ? t('Could not load {{path}}: {{error}}', { path, error: err.message }) : t('Could not load {{path}}.', { path }), 'danger');
                return;
            }
            say('');
            root.defaultView.location.hash = router.current().layout === 'tablet' ? '#/machine' : '#/run';
        });
    }

    /**
     * @brief Uploads files from this device to the top of the watch folder.
     *
     * The server replaces an existing file without asking, so the tablet asks
     * first: for one file, replace it or cancel; for several, replace the
     * ones already there or skip them and upload the rest. The files go one
     * after another; one that fails doesn't stop the others.
     *
     * @param files - Files from the file input
     */
    async function upload(files) {
        uploading = true;
        try {
            const top = folder === '' ? { files: entries } : await api('/api/watch/files', { method: 'POST', json: { path: '' } });
            const { existing } = planUploads(files.map((file) => file.name), top?.files);
            let chosen = files;
            if (existing.length > 0 && files.length === 1) {
                const replace = await confirm.ask({
                    title: t('Replace {{name}}?', { name: files[0].name }),
                    message: t('The watch folder already has {{name}}. The upload replaces it.', { name: files[0].name }),
                    confirmLabel: t('Replace')
                });
                if (!replace) {
                    return;
                }
            } else if (existing.length > 0) {
                const replace = await confirm.ask({
                    title: t('Replace files that are already there?'),
                    message: t('The watch folder already has {{names}}. Replace them, or skip them and upload the rest.', { names: listNames(existing) }),
                    confirmLabel: t('Replace them'),
                    cancelLabel: t('Skip them')
                });
                if (!replace) {
                    chosen = files.filter((file) => !existing.includes(file.name));
                }
            }
            if (chosen.length === 0) {
                say(t('Nothing was uploaded.'));
                return;
            }
            const done = [];
            const failed = [];
            for (const [index, file] of chosen.entries()) {
                say(chosen.length === 1
                    ? t('Uploading {{name}} ({{size}})…', { name: file.name, size: formatSize(file.size) })
                    : t('Uploading {{name}} ({{size}}), {{index}} of {{total}}…', { name: file.name, size: formatSize(file.size), index: index + 1, total: chosen.length }));
                try {
                    await api(`/api/watch/file?file=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file });
                    done.push(file.name);
                } catch (err) {
                    failed.push({ name: file.name, error: err.message || t('unknown error') });
                }
            }
            // Show the top, with the one uploaded file selected, ready to load.
            chosen.filter((file) => done.includes(file.name)).forEach(({ name, size }) => {
                recentUploads.set(name, { size, until: Date.now() + UPLOAD_RECHECK_FOR });
            });
            openFolder('');
            selected = done.length === 1 ? done[0] : '';
            if (failed.length === 0) {
                say(done.length === 1
                    ? t('Uploaded {{name}} to the top of the watch folder.', { name: done[0] })
                    : t('Uploaded {{done}} of {{total}} files to the top of the watch folder.', { done: done.length, total: chosen.length }));
            } else if (chosen.length === 1) {
                say(t('Could not upload {{name}}: {{error}}', failed[0]), 'danger');
            } else {
                say(t('Uploaded {{done}} of {{total}} files. Could not upload {{names}}.', {
                    done: done.length, total: chosen.length, names: listNames(failed.map((f) => f.name))
                }), 'danger');
            }
        } catch (err) {
            say(t('Could not upload: {{error}}', { error: err.message || t('unknown error') }), 'danger');
        } finally {
            uploading = false;
        }
    }

    /**
     * @brief Shows the folder path and the sort choice.
     */
    function renderHead() {
        // "./" is the top of the watch folder (its own name is not known here).
        // It stays in place; the folders after it scroll, showing the open one.
        const crumbs = pathCrumbs(folder);
        const crumb = ({ label, path }, index) => {
            const open = index === crumbs.length - 1;
            return el('button', {
                type: 'button',
                class: 'files-crumb',
                'aria-current': open ? 'location' : null,
                title: path === '' ? t('The top of the watch folder') : t('Open {{folder}}', { folder: path }),
                onclick: open ? null : () => openFolder(path)
            }, label);
        };
        const rest = el('span', { class: 'files-crumbs' }, ...crumbs.slice(1).map((c, i) => crumb(c, i + 1)));
        pathLabel.replaceChildren(crumb(crumbs[0], 0), rest);
        showPathEnd();
        upButton.disabled = folder === '';
        // Inside a subfolder, say where an upload goes.
        uploadLabel.textContent = folder ? t('Upload to top') : t('Upload');
        uploadLabel.parentElement.title = t('Upload files from this device to the top of the watch folder');
        uploadLabel.parentElement.setAttribute('aria-label', uploadLabel.textContent);
        const sort = settings.get().filesSort;
        sortSeg.replaceChildren(...[['date', t('Date'), t('Newest first')], ['name', t('Name'), t('By name')]].map(([value, label, title]) => el('button', {
            type: 'button',
            title,
            'aria-pressed': sort === value ? 'true' : 'false',
            onclick: () => settings.update({ filesSort: value })
        }, label)));
        note.textContent = t('Uploads go to the top of the watch folder.');
    }

    /**
     * @brief Scrolls a long path to its end, the open folder.
     *
     * Only possible once the panel is laid out, so it runs on the next frame
     * and again when the panel comes into view.
     */
    function showPathEnd() {
        root.defaultView.requestAnimationFrame(() => {
            const rest = pathLabel.querySelector('.files-crumbs');
            if (rest) {
                rest.scrollLeft = rest.scrollWidth;
            }
        });
    }

    /**
     * @brief Shows the loaded program and the Unload button.
     */
    function renderLoaded() {
        const { gcode, workflow, connection: conn } = model.get();
        loadedRow.hidden = !gcode.loaded;
        loadedName.textContent = gcode.name;
        unloadButton.disabled = conn.status !== 'open' || workflow.state !== 'idle';
        unloadButton.title = unloadButton.disabled ? t('Stop the job before unloading') : t('Unload the program from cncjs');
    }

    /**
     * @brief Builds the list of folders and files.
     */
    function renderList() {
        if (state === 'loading' && entries.length === 0) {
            list.replaceChildren(el('div', { class: 'list-item label' }, t('Reading the folder…')));
            return;
        }
        if (state === 'unconfigured') {
            list.replaceChildren(el('div', { class: 'list-item label' },
                t('cncjs has no watch folder. Add "watchDirectory" to .cncrc and restart cncjs.')));
            return;
        }
        if (state === 'error') {
            list.replaceChildren(el('div', { class: 'list-item', style: 'color: var(--danger)' }, errorText));
            return;
        }

        const { gcode, connection: conn, workflow } = model.get();
        const availability = loadAvailability({ connected: conn.status === 'open', workflow: workflow.state });
        const shown = arrangeEntries(entries, { sort: settings.get().filesSort, filter: filterInput.value });
        if (shown.length === 0) {
            list.replaceChildren(el('div', { class: 'list-item label' }, filterInput.value ? t('No file matches the filter.') : t('This folder is empty.')));
            return;
        }

        list.replaceChildren(...shown.map((entry) => {
            const path = joinPath(folder, entry.name);
            if (entry.type === 'd') {
                return el('button', {
                    type: 'button',
                    class: 'list-item file-row',
                    onclick: () => openFolder(path)
                }, icon(FOLDER_ICON), el('span', { class: 'file-name grow' }, entry.name));
            }

            const isLoaded = gcode.loaded && gcode.name === path;
            const meta = [formatSize(entry.size), formatDate(entry.mtime), isLoaded ? 'loaded' : ''].filter(Boolean).join(' · ');
            const row = el('button', {
                type: 'button',
                class: 'list-item file-row',
                'aria-expanded': selected === entry.name ? 'true' : 'false',
                onclick: () => {
                    selected = selected === entry.name ? '' : entry.name;
                    renderList();
                }
            }, icon(FILE_ICON), el('span', { class: 'file-text grow' },
                el('span', { class: 'file-name' }, entry.name),
                el('span', { class: 'label' }, meta)));
            if (selected !== entry.name) {
                return row;
            }
            return el('div', { class: 'file-selected' }, row,
                el('div', { class: 'file-actions' },
                    el('button', {
                        type: 'button',
                        class: 'btn primary grow',
                        disabled: !availability.canLoad,
                        title: availability.reason || t('Load {{name}} into cncjs', { name: entry.name }),
                        onclick: () => load(path)
                    }, isLoaded ? t('Load again') : t('Load'))),
                availability.reason ? el('p', { class: 'label file-reason' }, availability.reason) : null);
        }));
    }

    upButton.addEventListener('click', () => openFolder(parentPath(folder)));
    refreshButton.addEventListener('click', () => refresh());
    filterInput.addEventListener('input', renderList);
    unloadButton.addEventListener('click', () => connection.command('gcode:unload'));
    uploadInput.addEventListener('change', () => {
        const files = [...(uploadInput.files || [])];
        uploadInput.value = '';
        // One upload at a time: files chosen while one runs would race it.
        if (files.length > 0 && !uploading) {
            upload(files);
        }
    });

    settings.subscribe(() => {
        renderHead();
        renderList();
    });
    model.subscribe(['gcode', 'workflow', 'connection'], () => {
        renderLoaded();
        renderList();
    });
    // Read the folder each time the panel comes into view.
    router.subscribe(({ panels }) => {
        const shown = panels.includes('files');
        if (shown && !wasShown) {
            showPathEnd();
            refresh();
        }
        wasShown = shown;
    });

    renderHead();
    renderLoaded();
    if (router.current().panels.includes('files')) {
        wasShown = true;
        refresh();
    }
}
