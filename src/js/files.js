/*
 * Rules for the watch-folder browser, without DOM.
 *
 * cncjs lists one folder at a time (POST /api/watch/files with a path
 * relative to the watch folder; '' is the top) and loads a file with the
 * `watchdir:load` command and the same relative path. Uploads always land
 * in the top folder: the server strips any folder from the name.
 */

import { currentLanguage, t } from './i18n.js';

/**
 * @brief Joins a folder path and a name: ('', 'a') → 'a', ('a/b', 'c') → 'a/b/c'.
 * @param folder - a path relative to the watch folder
 * @param name - a file or folder name
 * @return the joined path
 */
export function joinPath(folder, name) {
    return folder ? `${folder}/${name}` : name;
}

/**
 * @brief Returns the folder above: 'a/b' → 'a', 'a' → ''.
 * @param folder - a path relative to the watch folder
 * @return the parent path
 */
export function parentPath(folder) {
    const at = folder.lastIndexOf('/');
    return at < 0 ? '' : folder.slice(0, at);
}

/**
 * @brief Splits a path into its folder names: 'a/b' → ['a', 'b'].
 * @param folder - a path relative to the watch folder
 * @return the names
 */
export function pathSegments(folder) {
    return folder ? folder.split('/').filter(Boolean) : [];
}

/**
 * @brief Splits a folder into the parts of its tappable path.
 *
 * 'jobs/2026/pcb' → './' (the top), 'jobs/', '2026/', 'pcb'. Each part
 * opens its folder; the last one is the folder that is open.
 *
 * @param folder - a path relative to the watch folder
 * @return [{ label, path }], the top first
 */
export function pathCrumbs(folder) {
    const names = pathSegments(folder);
    const crumbs = [{ label: './', path: '' }];
    names.forEach((name, index) => {
        crumbs.push({
            label: index < names.length - 1 ? `${name}/` : name,
            path: names.slice(0, index + 1).join('/')
        });
    });
    return crumbs;
}

/**
 * @brief Keeps the entries worth showing and puts them in order.
 *
 * Hidden files (dot names, including the server's temporary upload files)
 * are left out, as is anything that is neither a file nor a folder. Folders
 * come first, by name; files follow by date (newest first) or by name.
 *
 * @param entries - [{ name, type: 'f' | 'd' | ..., size, mtime }]
 * @param options.sort - 'date' or 'name'
 * @param options.filter - text the name must contain (any case); folders are always kept
 * @return the entries to show
 */
export function arrangeEntries(entries, { sort = 'date', filter = '' } = {}) {
    const needle = filter.trim().toLowerCase();
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    const visible = (entries || []).filter((entry) => entry && typeof entry.name === 'string' && !entry.name.startsWith('.'));
    const folders = visible.filter((entry) => entry.type === 'd').sort(byName);
    const files = visible
        .filter((entry) => entry.type === 'f' && (!needle || entry.name.toLowerCase().includes(needle)))
        .sort(sort === 'name' ? byName : (a, b) => (Date.parse(b.mtime) || 0) - (Date.parse(a.mtime) || 0) || byName(a, b));
    return [...folders, ...files];
}

/**
 * @brief Formats a file size: 512 B, 38 KB, 1.2 MB.
 * @param bytes - the size
 * @return the text, or '' when unknown
 */
export function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) {
        return '';
    }
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
        return `${Math.round(bytes / 1024)} KB`;
    }
    const mb = bytes / (1024 * 1024);
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/**
 * @brief Formats a modification time: 'today 18:02', 'yesterday 09:15', 'Dec 2', 'Dec 2, 2025'.
 * @param mtime - a date string or number
 * @param now - the current time, for tests
 * @return the text, or '' when unknown
 */
export function formatDate(mtime, now = new Date()) {
    const date = new Date(mtime);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    const locale = currentLanguage();
    const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
    if (days === 0) {
        return t('today {{time}}', { time });
    }
    if (days === 1) {
        return t('yesterday {{time}}', { time });
    }
    const sameYear = date.getFullYear() === now.getFullYear();
    return date.toLocaleDateString(locale, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * @brief Splits files chosen for upload into new ones and ones already there.
 * @param names - the names of the chosen files
 * @param top - the entries at the top of the watch folder
 * @return { existing, fresh }: names, in the order chosen
 */
export function planUploads(names, top) {
    const there = new Set((top || []).filter((entry) => entry.type === 'f').map((entry) => entry.name));
    return {
        existing: names.filter((name) => there.has(name)),
        fresh: names.filter((name) => !there.has(name)),
    };
}

/**
 * @brief Joins names for a sentence: 'a, b, c' or 'a, b, c, d, e …' when there are many.
 * @param names - the names
 * @param most - how many to show before the ellipsis
 * @return the text
 */
export function listNames(names, most = 5) {
    return names.length > most ? `${names.slice(0, most).join(', ')} …` : names.join(', ');
}

/**
 * @brief Tells whether a file can be loaded now.
 *
 * cncjs stops the workflow when a file is loaded, so loading is refused
 * while a job runs or is paused.
 *
 * @param options.connected - whether the port is open
 * @param options.workflow - 'idle', 'running' or 'paused'
 * @return { canLoad, reason }
 */
export function loadAvailability({ connected, workflow }) {
    if (!connected) {
        return { canLoad: false, reason: t('Connect to the machine to load a file.') };
    }
    if (workflow === 'running' || workflow === 'paused') {
        return { canLoad: false, reason: t('A job is running or paused. Stop it before loading another file.') };
    }
    return { canLoad: true, reason: '' };
}
