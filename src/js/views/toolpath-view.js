/*
 * The toolpath preview: a canvas showing the loaded program from the top or
 * at an angle, what is already cut, the tool, the work origin and, when
 * known, the machine's travel. Without a program it still shows the tool,
 * the origin and the travel, which helps when jogging by hand.
 *
 * The views follow Mitch Bradley's tablet displayer (WebUI-tablet-extension,
 * MIT): a top view and an oblique view (x' = 0.707x + 0.707y,
 * y' = -0.354x + 0.354y + z). The drawing is split into layers so a running
 * job costs little: the whole program is drawn once into a base layer, cut
 * lines are added to a "done" layer as the job goes on, and the visible
 * canvas only stacks the two and adds the tool on top.
 *
 * Colors come from the theme's CSS variables and follow the color mode:
 * cuts still to do --accent, cuts done --ok, rapids dashed --muted, machine
 * travel dashed --border, work origin --warn, tool --danger.
 */

import { t } from '../i18n.js';

/** Without a program, the view shows at least this many mm around the origin and the tool. */
const MIN_EMPTY_SIZE = 150;

const VIEWS = {
    top: (x, y) => [x, y],
    angle: (x, y, z) => [0.707 * x + 0.707 * y, -0.354 * x + 0.354 * y + z]
};

/**
 * @brief Creates the preview in a canvas.
 * @param canvas - the canvas element; it fills its parent
 * @param options.win - the window, for tests
 * @return { setProgram, setProgress, setTool, setTravel, setView, redraw }
 */
export function createToolpathView(canvas, { win = globalThis.window } = {}) {
    const doc = canvas.ownerDocument;
    const ctx = canvas.getContext('2d');
    const base = doc.createElement('canvas');
    const done = doc.createElement('canvas');

    let program = null;     // parseProgram() result
    let view = 'top';
    let received = 0;       // lines the controller has run
    let doneIndex = 0;      // segments already drawn into the done layer
    let tool = null;        // { x, y, z } in work coordinates
    let travel = null;      // { min: {x,y}, max: {x,y} } machine travel in work coordinates
    let transform = null;   // { scale, ox, oy } from projected mm to device pixels
    let colors = {};
    let frame = 0;

    /**
     * @brief Reads the theme colors.
     */
    function readColors() {
        const style = win.getComputedStyle(doc.documentElement);
        const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
        colors = {
            todo: read('--accent', '#0b6bcb'),
            done: read('--ok', '#2e7d32'),
            rapid: read('--muted', '#888'),
            travel: read('--border', '#999'),
            origin: read('--warn', '#b26a00'),
            tool: read('--danger', '#c62828'),
            text: read('--muted', '#888')
        };
    }

    /**
     * @brief Projects a point and maps it to device pixels.
     */
    function toPixel(x, y, z) {
        const [px, py] = VIEWS[view](x, y, z);
        return [transform.ox + px * transform.scale, transform.oy - py * transform.scale];
    }

    /**
     * @brief Tells whether a point is inside the canvas with some margin.
     * @param p - { x, y, z } in work coordinates
     * @return true when visible
     */
    function isVisible(p) {
        const [px, py] = toPixel(p.x, p.y, p.z);
        const margin = 8 * transform.ratio;
        return px >= margin && py >= margin && px <= canvas.width - margin && py <= canvas.height - margin;
    }

    /**
     * @brief Sizes the canvases to the parent and fits the drawing into them.
     * @return false when there is no room or nothing to draw
     */
    function layout() {
        const ratio = win.devicePixelRatio || 1;
        const box = canvas.parentElement.getBoundingClientRect();
        const width = Math.max(1, Math.round(box.width * ratio));
        const height = Math.max(1, Math.round(box.height * ratio));
        for (const c of [canvas, base, done]) {
            if (c.width !== width || c.height !== height) {
                c.width = width;
                c.height = height;
            }
        }
        canvas.style.width = `${box.width}px`;
        canvas.style.height = `${box.height}px`;
        const hasMoves = Boolean(program?.bounds);
        if ((program && !hasMoves) || (!program && !tool && !travel) || box.width < 10 || box.height < 10) {
            transform = null;
            return false;
        }

        // The box to fit: the program (or, without one, a minimum area around the origin
        // and the tool), the origin, the tool, and the travel when it matters.
        let min;
        let max;
        if (hasMoves) {
            ({ min, max } = program.bounds);
        } else {
            const t = tool || { x: 0, y: 0, z: 0 };
            min = { x: Math.min(0, t.x), y: Math.min(0, t.y), z: Math.min(0, t.z) };
            max = { x: Math.max(0, t.x), y: Math.max(0, t.y), z: Math.max(0, t.z) };
            for (const axis of ['x', 'y']) {
                const grow = Math.max(0, MIN_EMPTY_SIZE - (max[axis] - min[axis])) / 2;
                min[axis] -= grow;
                max[axis] += grow;
            }
        }
        const corners = [];
        for (const x of [min.x, max.x, 0]) {
            for (const y of [min.y, max.y, 0]) {
                for (const z of [min.z, max.z]) {
                    corners.push(VIEWS[view](x, y, z));
                }
            }
        }
        // The tool frames the view only without a program: a tool parked far away would
        // otherwise shrink the program to a corner.
        if (tool && !hasMoves) {
            corners.push(VIEWS[view](tool.x, tool.y, tool.z));
        }
        // With a program, the travel joins the fit only when the program leaves it, so the
        // problem shows; otherwise a small program would shrink to a corner of the machine.
        // Without a program the travel is the frame.
        const outside = travel && (!hasMoves || min.x < travel.min.x || max.x > travel.max.x || min.y < travel.min.y || max.y > travel.max.y);
        if (outside) {
            for (const x of [travel.min.x, travel.max.x]) {
                for (const y of [travel.min.y, travel.max.y]) {
                    corners.push(VIEWS[view](x, y, 0));
                }
            }
        }
        const xs = corners.map((p) => p[0]);
        const ys = corners.map((p) => p[1]);
        const left = Math.min(...xs);
        const right = Math.max(...xs);
        const bottom = Math.min(...ys);
        const top = Math.max(...ys);
        const inset = 16 * ratio;
        const scale = Math.min((width - 2 * inset) / Math.max(right - left, 1e-3), (height - 2 * inset) / Math.max(top - bottom, 1e-3));
        transform = {
            scale,
            ox: (width - (right - left) * scale) / 2 - left * scale,
            oy: (height + (top - bottom) * scale) / 2 + bottom * scale,
            ratio
        };
        return true;
    }

    /**
     * @brief Draws segments into a layer as one path per kind.
     * @param target - the 2D context
     * @param from - first segment
     * @param to - one past the last segment
     * @param options.feedColor - color of feed moves
     * @param options.rapids - whether to draw rapids
     */
    function drawSegments(target, from, to, { feedColor, rapids }) {
        const { coords, kinds } = program;
        const feeds = new Path2D();
        const fast = new Path2D();
        for (let i = from; i < to; i++) {
            const path = kinds[i] === 1 ? feeds : (rapids ? fast : null);
            if (!path) continue;
            const k = i * 6;
            const [x1, y1] = toPixel(coords[k], coords[k + 1], coords[k + 2]);
            const [x2, y2] = toPixel(coords[k + 3], coords[k + 4], coords[k + 5]);
            path.moveTo(x1, y1);
            path.lineTo(x2, y2);
        }
        target.lineCap = 'round';
        target.lineJoin = 'round';
        if (rapids) {
            target.setLineDash([4 * transform.ratio, 4 * transform.ratio]);
            target.strokeStyle = colors.rapid;
            target.lineWidth = 1 * transform.ratio;
            target.stroke(fast);
            target.setLineDash([]);
        }
        target.strokeStyle = feedColor;
        target.lineWidth = 1.5 * transform.ratio;
        target.stroke(feeds);
    }

    /**
     * @brief Redraws the base layer (the whole program) and the done layer.
     */
    function drawLayers() {
        const b = base.getContext('2d');
        const d = done.getContext('2d');
        b.clearRect(0, 0, base.width, base.height);
        d.clearRect(0, 0, done.width, done.height);
        doneIndex = 0;
        if (!layout() || !program) {
            return;
        }
        drawSegments(b, 0, program.count, { feedColor: colors.todo, rapids: true });
        advanceDone();
    }

    /**
     * @brief Adds the newly cut lines to the done layer.
     */
    function advanceDone() {
        if (!transform || !program) {
            return;
        }
        let end = doneIndex;
        while (end < program.count && program.lines[end] < received) {
            end += 1;
        }
        if (end > doneIndex) {
            drawSegments(done.getContext('2d'), doneIndex, end, { feedColor: colors.done, rapids: false });
            doneIndex = end;
        }
    }

    /**
     * @brief Stacks the layers and draws travel, origin and tool on the visible canvas.
     */
    function compose() {
        frame = 0;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (!transform) {
            if (program && !program.bounds) {
                const ratio = win.devicePixelRatio || 1;
                ctx.fillStyle = colors.text;
                ctx.font = `${14 * ratio}px system-ui, sans-serif`;
                ctx.textAlign = 'center';
                ctx.fillText(t('No moves to draw'), canvas.width / 2, canvas.height / 2);
            }
            return;
        }
        const r = transform.ratio;
        if (travel) {
            ctx.setLineDash([6 * r, 4 * r]);
            ctx.strokeStyle = colors.travel;
            ctx.lineWidth = 1 * r;
            ctx.beginPath();
            const corners = [[travel.min.x, travel.min.y], [travel.max.x, travel.min.y], [travel.max.x, travel.max.y], [travel.min.x, travel.max.y]];
            corners.forEach(([x, y], i) => {
                const [px, py] = toPixel(x, y, 0);
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            });
            ctx.closePath();
            ctx.stroke();
            ctx.setLineDash([]);
        }
        ctx.drawImage(base, 0, 0);
        ctx.drawImage(done, 0, 0);

        // Work origin: a small cross.
        const [ox, oy] = toPixel(0, 0, 0);
        ctx.strokeStyle = colors.origin;
        ctx.lineWidth = 1.5 * r;
        ctx.beginPath();
        ctx.moveTo(ox - 7 * r, oy);
        ctx.lineTo(ox + 7 * r, oy);
        ctx.moveTo(ox, oy - 7 * r);
        ctx.lineTo(ox, oy + 7 * r);
        ctx.stroke();

        if (tool) {
            const [tx, ty] = toPixel(tool.x, tool.y, tool.z);
            ctx.fillStyle = colors.tool;
            ctx.beginPath();
            ctx.arc(tx, ty, 5 * r, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    /**
     * @brief Asks for a compose on the next frame (many updates arrive per second).
     */
    function schedule() {
        if (!frame) {
            frame = win.requestAnimationFrame(compose);
        }
    }

    /**
     * @brief Redraws everything: after a resize, a theme change or a new program.
     */
    function redraw() {
        readColors();
        drawLayers();
        schedule();
    }

    if (typeof win.ResizeObserver === 'function') {
        new win.ResizeObserver(() => redraw()).observe(canvas.parentElement);
    }
    new win.MutationObserver(() => redraw()).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });

    return {
        /**
         * @brief Shows a program (a parseProgram() result), or nothing.
         * @param parsed - the program, or null
         */
        setProgram(parsed) {
            program = parsed;
            received = 0;
            redraw();
        },
        /**
         * @brief Marks lines as cut.
         * @param lines - how many program lines have run (blank lines not counted)
         */
        setProgress(lines) {
            const next = Math.max(0, Number(lines) || 0);
            if (next === received) {
                return;
            }
            if (next < received) {
                received = next;
                drawLayers();
            } else {
                received = next;
                advanceDone();
            }
            schedule();
        },
        /**
         * @brief Moves the tool marker.
         * @param position - { x, y, z } in work coordinates (mm), or null to hide it
         */
        setTool(position) {
            const appeared = Boolean(position) !== Boolean(tool);
            tool = position;
            // Without a program, fit again when the tool shows up or leaves the view (jogging far away).
            if (!program && (appeared || (tool && transform && !isVisible(tool)))) {
                redraw();
                return;
            }
            schedule();
        },
        /**
         * @brief Shows the machine travel.
         * @param box - { min: {x, y}, max: {x, y} } in work coordinates (mm), or null
         */
        setTravel(box) {
            const same = JSON.stringify(box) === JSON.stringify(travel);
            travel = box;
            if (!same) {
                redraw();
            }
        },
        /**
         * @brief Switches between the top view and the angled view.
         * @param name - 'top' or 'angle'
         */
        setView(name) {
            if (VIEWS[name] && name !== view) {
                view = name;
                redraw();
            }
        },
        redraw
    };
}
