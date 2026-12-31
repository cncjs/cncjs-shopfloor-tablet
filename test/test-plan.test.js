import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRepository, checkTestPlan } from '../tools/check-test-plan.mjs';

const plan = [
    '| ID | P | Steps | Expected | Auto |',
    '|---|---|---|---|---|',
    '| JOG-01 | P1 | Tap X+. | It moves. | E2E |',
    '| POS-01 | P2 | 25.4 Enter 2 ÷. | 12.7 | E2E, UNIT |',
    '| HOM-01 | P1 | Home. | It homes. | MAN |'
].join('\n');

test('the plan and the tests agree (docs/testing/test-plan.md)', () => {
    const { problems } = checkRepository();
    assert.deepEqual(problems, []);
});

test('a case marked E2E or UNIT needs a test that names it', () => {
    const { problems } = checkTestPlan({
        planText: plan,
        unitSources: [{ file: 'test/rpn.test.js', text: "test('[POS-01] 12.7', () => {});" }],
        e2eSources: [{ file: 'test/e2e/jog.e2e.mjs', text: "test('[JOG-01] moves', async () => {});" }]
    });
    assert.deepEqual(problems, ['POS-01 is marked E2E, but no test in test/e2e names [POS-01]']);
});

test('a test may not name an unknown case, or one not marked for its kind', () => {
    const { problems } = checkTestPlan({
        planText: plan,
        unitSources: [{ file: 'test/a.test.js', text: "test('[POS-01] [HOM-01] x', () => {}); test('[XYZ-99] y', () => {});" }],
        e2eSources: [{ file: 'test/e2e/a.e2e.mjs', text: "test('[JOG-01] [POS-01] z', async () => {});" }]
    });
    assert.deepEqual(problems.sort(), [
        'test/a.test.js names [HOM-01], but the plan doesn\'t mark it UNIT',
        'test/a.test.js names [XYZ-99], which is not in the plan'
    ]);
});

test('an ID used twice in the plan is reported', () => {
    const { problems } = checkTestPlan({ planText: plan + '\n| HOM-01 | P2 | Again. | x | MAN |', unitSources: [], e2eSources: [] });
    assert.ok(problems.includes('HOM-01 is in the plan twice'));
});
