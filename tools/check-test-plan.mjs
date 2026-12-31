#!/usr/bin/env node
/*
 * Checks that docs/testing/test-plan.md and the tests agree.
 *
 * Every case in the plan has an ID (e.g. JOG-01) and an Auto column: E2E,
 * UNIT, both, or MAN. A test names the cases it covers at the start of its
 * name, e.g. test('[JOG-01] X+ jogs ...'). Unit tests are test/*.test.js,
 * end-to-end tests test/e2e/*.e2e.mjs.
 *
 * The check fails when:
 * - an ID appears twice in the plan;
 * - a case marked E2E (or UNIT) has no such test;
 * - a test names an ID the plan doesn't have, or one not marked for its kind.
 *
 * Usage: node tools/check-test-plan.mjs     prints a summary, exits 1 on problems
 * The same check runs in `npm test` (test/test-plan.test.js).
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLAN = join(ROOT, 'docs', 'testing', 'test-plan.md');

const ROW = /^\|\s*([A-Z0-9]+-\d{2})\s*\|\s*(P[1-3])\s*\|.*\|\s*([A-Z0-9, ]+?)\s*\|\s*$/;
const TEST_NAME = /\btest\(\s*(['"`])((?:\[[A-Z0-9]+-\d{2}\]\s*)+)/g;

/**
 * @brief Reads the cases from the plan.
 * @param text - the plan's markdown
 * @return { cases: Map(id -> { priority, auto: Set }), duplicates: [id] }
 */
export function readPlan(text) {
    const cases = new Map();
    const duplicates = [];
    for (const line of text.split('\n')) {
        const m = ROW.exec(line);
        if (!m) {
            continue;
        }
        const [, id, priority, auto] = m;
        if (cases.has(id)) {
            duplicates.push(id);
        }
        cases.set(id, { priority, auto: new Set(auto.split(',').map((a) => a.trim()).filter(Boolean)) });
    }
    return { cases, duplicates };
}

/**
 * @brief Finds the case IDs that tests name.
 * @param sources - [{ file, text }]
 * @return Map(id -> [file])
 */
export function readTestIds(sources) {
    const ids = new Map();
    for (const { file, text } of sources) {
        for (const m of text.matchAll(TEST_NAME)) {
            for (const [, id] of m[2].matchAll(/\[([A-Z0-9]+-\d{2})\]/g)) {
                ids.set(id, [...(ids.get(id) || []), file]);
            }
        }
    }
    return ids;
}

/**
 * @brief Compares the plan with the tests.
 * @return { problems: [string], summary: { cases, e2e, unit, manual } }
 */
export function checkTestPlan({ planText, unitSources, e2eSources }) {
    const { cases, duplicates } = readPlan(planText);
    const unit = readTestIds(unitSources);
    const e2e = readTestIds(e2eSources);
    const problems = duplicates.map((id) => `${id} is in the plan twice`);

    for (const [id, { auto }] of cases) {
        for (const a of auto) {
            if (!['E2E', 'UNIT', 'MAN'].includes(a)) {
                problems.push(`${id}: unknown Auto value "${a}"`);
            }
        }
        if (auto.has('E2E') && !e2e.has(id)) {
            problems.push(`${id} is marked E2E, but no test in test/e2e names [${id}]`);
        }
        if (auto.has('UNIT') && !unit.has(id)) {
            problems.push(`${id} is marked UNIT, but no test in test/ names [${id}]`);
        }
    }
    for (const [kind, ids] of [['E2E', e2e], ['UNIT', unit]]) {
        for (const [id, files] of ids) {
            if (!cases.has(id)) {
                problems.push(`${files[0]} names [${id}], which is not in the plan`);
            } else if (!cases.get(id).auto.has(kind)) {
                problems.push(`${files[0]} names [${id}], but the plan doesn't mark it ${kind}`);
            }
        }
    }
    const count = (a) => [...cases.values()].filter((c) => c.auto.has(a)).length;
    return { problems, summary: { cases: cases.size, e2e: count('E2E'), unit: count('UNIT'), manual: count('MAN') } };
}

/** @brief Reads the plan and the test files from the repository and checks them. */
export function checkRepository(root = ROOT) {
    // test-plan.test.js tests this check with made-up IDs; it covers no case itself.
    const read = (dir, suffix) => readdirSync(join(root, dir)).filter((f) => f.endsWith(suffix) && f !== 'test-plan.test.js')
        .map((f) => ({ file: `${dir}/${f}`, text: readFileSync(join(root, dir, f), 'utf8') }));
    return checkTestPlan({
        planText: readFileSync(PLAN, 'utf8'),
        unitSources: read('test', '.test.js'),
        e2eSources: read('test/e2e', '.e2e.mjs')
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const { problems, summary } = checkRepository();
    console.log(`Test plan: ${summary.cases} cases; ${summary.e2e} with end-to-end tests, ${summary.unit} with unit tests, ${summary.manual} manual.`);
    for (const p of problems) {
        console.error('  ✕ ' + p);
    }
    process.exit(problems.length ? 1 : 0);
}
