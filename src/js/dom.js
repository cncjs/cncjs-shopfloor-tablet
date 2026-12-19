/*
 * Small DOM helpers. Views build elements with these instead of innerHTML,
 * so text from the server is never parsed as markup.
 */

/**
 * @brief Finds the first element matching a selector.
 * @param selector - CSS selector
 * @param root - element or document to search in
 * @return the element, or null
 */
export function $(selector, root = document) {
    return root.querySelector(selector);
}

/**
 * @brief Finds all elements matching a selector.
 * @param selector - CSS selector
 * @param root - element or document to search in
 * @return an array of elements
 */
export function $$(selector, root = document) {
    return [...root.querySelectorAll(selector)];
}

/**
 * @brief Creates an element with attributes and children.
 * @param tag - tag name
 * @param attrs - attributes; 'class' sets className, 'on<event>' adds a listener, true/false toggle boolean attributes
 * @param children - strings (added as text) or nodes; null and false are skipped
 * @return the new element
 */
export function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
        if (value === null || value === undefined || value === false) {
            continue;
        }
        if (name === 'class') {
            node.className = value;
        } else if (name.startsWith('on') && typeof value === 'function') {
            node.addEventListener(name.slice(2), value);
        } else if (value === true) {
            node.setAttribute(name, '');
        } else {
            node.setAttribute(name, String(value));
        }
    }
    for (const child of children.flat()) {
        if (child === null || child === undefined || child === false) {
            continue;
        }
        node.append(child instanceof Node ? child : String(child));
    }
    return node;
}
