/*
 * The G-code listing on the Run tab: which lines of the loaded program
 * cncjs has sent, which the controller has answered, and which failed.
 *
 * cncjs streams only the non-blank lines of a program (Sender.load splits
 * on '\n' and drops lines that are empty after trimming). sender:status
 * counts into that list: `sent` lines have gone to the controller,
 * `received` have been answered (comment-only lines are answered as soon
 * as they are sent). So for line i of that list:
 *
 *   i < received          done: the controller answered it
 *   received <= i < sent  sent: in the controller's buffer, not answered yet;
 *                         the first of these is the line running now
 *   i >= sent             still to come
 *
 * When a line fails while a job runs, cncjs writes `> <line> (ln=N)` to the
 * console just before `error:<code> (<text>)`, with N counted from 1 in the
 * same list (GrblController; the text it shows is the line before, but N
 * is the failing one). The error tracker pairs the two.
 *
 * Kept free of the DOM so it can be unit tested.
 */

/**
 * @brief Splits a program into the lines cncjs streams, with their line
 *        numbers in the file.
 * @param text - the program text
 * @return [{ number, text }]: number counts from 1 and includes blank lines
 */
export function programLines(text) {
    const lines = [];
    String(text ?? '').split('\n').forEach((line, i) => {
        if (line.trim().length > 0) {
            lines.push({ number: i + 1, text: line.replace(/\r$/, '') });
        }
    });
    return lines;
}

/**
 * @brief Tells the state of one streamed line.
 * @param index - the line's index among the streamed lines, from 0
 * @param sender - { sent, received } from sender:status
 * @param errors - Map of index to error text
 * @return 'error', 'done', 'running', 'sent' or 'pending'
 */
export function lineState(index, sender, errors) {
    if (errors?.has(index)) {
        return 'error';
    }
    const sent = Number(sender?.sent) || 0;
    const received = Number(sender?.received) || 0;
    if (index < received) {
        return 'done';
    }
    if (index < sent) {
        return index === received ? 'running' : 'sent';
    }
    return 'pending';
}

/**
 * @brief Returns the line to keep in view while following the job: the one
 *        running now, else the last one answered.
 * @param sender - { sent, received, total } from sender:status
 * @return the index, or -1 when nothing has been sent
 */
export function followIndex(sender) {
    const sent = Number(sender?.sent) || 0;
    const received = Number(sender?.received) || 0;
    if (received < sent) {
        return received;
    }
    return received > 0 ? received - 1 : -1;
}

/**
 * @brief Works out which rows to draw for a scrolled list with rows of one height.
 * @param scrollTop - how far the list is scrolled, px
 * @param viewHeight - the visible height, px
 * @param rowHeight - the height of one row, px
 * @param count - the number of rows
 * @param overscan - extra rows above and below, so a fast scroll shows no gap
 * @return { first, last }: the rows to draw, last excluded
 */
export function visibleRange(scrollTop, viewHeight, rowHeight, count, overscan = 10) {
    const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
    const last = Math.min(count, Math.ceil((scrollTop + viewHeight) / rowHeight) + overscan);
    return { first, last: Math.max(first, last) };
}

/**
 * @brief Returns the scroll position that keeps a row a third down the view,
 *        so the lines coming next are visible below it.
 * @param index - the row
 * @param viewHeight - the visible height, px
 * @param rowHeight - the height of one row, px
 * @param count - the number of rows
 * @return the scrollTop, px
 */
export function scrollFor(index, viewHeight, rowHeight, count) {
    const max = Math.max(0, count * rowHeight - viewHeight);
    const top = index * rowHeight - Math.floor(viewHeight / 3);
    return Math.min(max, Math.max(0, top));
}

/**
 * @brief Creates the tracker that finds which program line an error belongs to.
 * @return { read(text), errors, reset() }: read() takes each console line
 *         from the controller and returns true when it marked a line
 */
export function createErrorTracker() {
    const errors = new Map();
    let pending = -1;   // index from the last `(ln=N)` line, waiting for its error
    return {
        errors,
        read(text) {
            const line = String(text);
            const ln = /^> .*\(ln=(\d+)\)\s*$/.exec(line);
            if (ln) {
                pending = Number(ln[1]) - 1;
                return false;
            }
            if (pending >= 0 && /^error:/i.test(line)) {
                errors.set(pending, line);
                pending = -1;
                return true;
            }
            pending = -1;
            return false;
        },
        reset() {
            errors.clear();
            pending = -1;
        },
    };
}
