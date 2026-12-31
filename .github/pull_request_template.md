## Summary

<!-- What does this change, and why? Link the issue it fixes, e.g. "Fixes #12". -->

## Changes

<!-- The main changes, one line each. -->

-

## Testing

<!-- How you tested it. Name the test plan cases (docs/testing/test-plan.md) you ran by hand, and on what. -->

- Automated: `npm test`, `npm run test:e2e`
- By hand: <!-- e.g. JOG-01 to JOG-10 on Grbl 1.1h, Samsung Tab S4 / Edge -->

## Checklist

- [ ] Unit tests pass (`npm test`), and new logic has tests.
- [ ] End-to-end tests pass (`npm run test:e2e`).
- [ ] The [test plan](https://github.com/cncjs/cncjs-shopfloor-tablet/blob/next/docs/testing/test-plan.md) covers the change: new or changed behaviour has a case, with E2E or UNIT where it can be automated, and the tests name it, e.g. `test('[JOG-01] …')`.
- [ ] New or changed texts are in all `src/locales/*.json` (`node tools/extract-texts.mjs --check`).
- [ ] The [user guide](https://github.com/cncjs/cncjs-shopfloor-tablet/blob/next/docs/README.md) is updated, with screenshots for visible changes.
- [ ] Nothing can be sent to the machine at a time it would be unsafe (during a job or a pause, in alarm), or the PR says why.
