/*
 * Names for serial ports.
 *
 * A port can be given a name in ~/.cncrc, e.g.
 *   "ports": [{ "path": "/dev/ttyUSB0", "manufacturer": "AnoleX 3030 Pro" }]
 * cncjs sends these entries with `startup` (server.configuredPorts in the
 * model). A configured entry's name is shown first, with the device path as
 * detail; ports without one show their path first.
 */

/**
 * @brief Finds the name configured in .cncrc for a port.
 * @param path - the port path, e.g. '/dev/ttyUSB0'
 * @param configuredPorts - the ports entry of .cncrc, as sent with `startup`
 * @return the configured name, or '' when the port has none
 */
export function configuredPortName(path, configuredPorts = []) {
    const entry = configuredPorts.find((p) => p && (p.path === path || p.comName === path));
    if (!entry) {
        return '';
    }
    return String(entry.name || entry.manufacturer || '').trim();
}

/**
 * @brief Works out how to label a port in lists.
 * @param port - a port from `serialport:list`: { port, manufacturer, inuse }
 * @param configuredPorts - the ports entry of .cncrc, as sent with `startup`
 * @return { primary, secondary, named } where named tells whether primary is a configured name
 */
export function describePortEntry(port, configuredPorts = []) {
    const name = configuredPortName(port.port, configuredPorts);
    if (name) {
        return { primary: name, secondary: port.port, named: true };
    }
    return { primary: port.port, secondary: port.manufacturer || '', named: false };
}

/**
 * @brief Returns a short label for a port: its configured name, or the path without /dev/.
 * @param path - the port path
 * @param configuredPorts - the ports entry of .cncrc, as sent with `startup`
 * @return e.g. 'AnoleX 3030 Pro' or 'ttyUSB0'
 */
export function shortPortLabel(path, configuredPorts = []) {
    return configuredPortName(path, configuredPorts) || String(path || '').replace(/^\/dev\//, '');
}
