/*
 * RPN calculator for typing positions, like the one in the v2 tablet.
 *
 * Type a number, Enter pushes it, an operator combines the entry (or the top
 * of the stack) with the value below. Example: 25.4 Enter 2 ÷ gives 12.7.
 * The calculator is a plain value: every key returns a new state.
 */

/**
 * @brief Returns an empty calculator.
 * @return { stack: number[], entry: string, fresh }; fresh means the next digit starts a new entry
 */
export function emptyCalculator() {
    return { stack: [], entry: '', fresh: false };
}

/**
 * @brief Returns a calculator that starts with a value in the entry, e.g. the current position.
 * @param value - the starting value
 * @return the calculator; the first digit typed replaces the value
 */
export function calculatorWith(value) {
    return { stack: [], entry: String(value), fresh: true };
}

/**
 * @brief Reads the value the calculator shows: the entry, or the top of the stack.
 * @param calc - the calculator
 * @return the number, or NaN when there is none
 */
export function currentValue(calc) {
    if (calc.entry !== '' && calc.entry !== '-' && calc.entry !== '.') {
        return Number(calc.entry);
    }
    return calc.stack.length > 0 ? calc.stack[calc.stack.length - 1] : NaN;
}

/**
 * @brief Applies a key press.
 * @param calc - the calculator
 * @param key - '0'-'9', '.', 'sign', 'enter', '+', '-', '*', '/', 'back', 'clear', 'swap'
 * @return the new calculator
 */
export function press(calc, key) {
    const { stack, entry, fresh } = calc;

    if (/^[0-9]$/.test(key)) {
        const base = fresh ? '' : entry;
        if (base === '0') {
            return { stack, entry: key, fresh: false };
        }
        return { stack, entry: base + key, fresh: false };
    }

    switch (key) {
    case '.': {
        const base = fresh ? '' : entry;
        if (base.includes('.')) {
            return calc;
        }
        return { stack, entry: (base === '' || base === '-' ? base + '0' : base) + '.', fresh: false };
    }
    case 'sign':
        if (entry !== '') {
            return { stack, entry: entry.startsWith('-') ? entry.slice(1) : '-' + entry, fresh };
        }
        if (stack.length > 0) {
            return { stack: [...stack.slice(0, -1), -stack[stack.length - 1]], entry, fresh };
        }
        return { stack, entry: '-', fresh: false };
    case 'enter': {
        const value = currentValue(calc);
        if (!Number.isFinite(value)) {
            return calc;
        }
        // Enter with an empty entry duplicates the top of the stack, like an HP calculator.
        return { stack: [...stack, value], entry: '', fresh: false };
    }
    case '+':
    case '-':
    case '*':
    case '/': {
        let operands = stack;
        if (entry !== '' && Number.isFinite(Number(entry))) {
            operands = [...stack, Number(entry)];
        }
        if (operands.length < 2) {
            return calc;
        }
        const b = operands[operands.length - 1];
        const a = operands[operands.length - 2];
        const result = { '+': a + b, '-': a - b, '*': a * b, '/': a / b }[key];
        if (!Number.isFinite(result)) {
            return calc;
        }
        return { stack: [...operands.slice(0, -2), result], entry: '', fresh: false };
    }
    case 'back':
        if (fresh) {
            return { stack, entry: '', fresh: false };
        }
        return { stack, entry: entry.slice(0, -1), fresh: false };
    case 'clear':
        return emptyCalculator();
    case 'swap': {
        const operands = entry !== '' && Number.isFinite(Number(entry)) ? [...stack, Number(entry)] : stack;
        if (operands.length < 2) {
            return calc;
        }
        const a = operands[operands.length - 2];
        const b = operands[operands.length - 1];
        return { stack: [...operands.slice(0, -2), b, a], entry: '', fresh: false };
    }
    default:
        return calc;
    }
}
