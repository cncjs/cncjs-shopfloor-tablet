import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCalculator, calculatorWith, currentValue, press } from '../src/js/rpn.js';

/**
 * @brief Presses a sequence of keys.
 * @param calc - starting calculator
 * @param keys - keys to press
 */
function keys(calc, ...list) {
    return list.reduce(press, calc);
}

test('[POS-01] 25.4 Enter 2 ÷ gives 12.7, as in the v2 tablet', () => {
    const calc = keys(emptyCalculator(), '2', '5', '.', '4', 'enter', '2', '/');
    assert.equal(currentValue(calc), 12.7);
});

test('the four operators', () => {
    assert.equal(currentValue(keys(emptyCalculator(), '6', 'enter', '2', '+')), 8);
    assert.equal(currentValue(keys(emptyCalculator(), '6', 'enter', '2', '-')), 4);
    assert.equal(currentValue(keys(emptyCalculator(), '6', 'enter', '2', '*')), 12);
    assert.equal(currentValue(keys(emptyCalculator(), '6', 'enter', '2', '/')), 3);
});

test('division by zero is ignored', () => {
    const calc = keys(emptyCalculator(), '6', 'enter', '0', '/');
    assert.equal(currentValue(calc), 0, 'the entry stays');
    assert.deepEqual(calc.stack, [6]);
});

test('[POS-04] sign, decimal point and backspace edit the entry', () => {
    assert.equal(currentValue(keys(emptyCalculator(), '1', '2', 'sign')), -12);
    assert.equal(keys(emptyCalculator(), '.', '5').entry, '0.5');
    assert.equal(keys(emptyCalculator(), '1', '.', '.', '2').entry, '1.2', 'one decimal point only');
    assert.equal(keys(emptyCalculator(), '1', '2', 'back').entry, '1');
    assert.equal(keys(emptyCalculator(), 'sign', '3').entry, '-3');
});

test('a calculator started with the current position is replaced by the first digit', () => {
    const calc = calculatorWith(12.5);
    assert.equal(currentValue(calc), 12.5);
    assert.equal(keys(calc, '3').entry, '3');
    assert.equal(keys(calc, 'enter', '2', '+').stack[0], 14.5, 'or used as an operand after Enter');
});

test('[POS-04] swap and clear', () => {
    const calc = keys(emptyCalculator(), '1', 'enter', '2', 'swap');
    assert.deepEqual(calc.stack, [2, 1]);
    assert.deepEqual(keys(calc, 'clear'), emptyCalculator());
});

test('an operator with too few values does nothing', () => {
    const calc = keys(emptyCalculator(), '5', '+');
    assert.equal(currentValue(calc), 5);
});
