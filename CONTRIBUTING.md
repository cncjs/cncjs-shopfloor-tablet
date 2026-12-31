# Contributing

Thanks for helping. This page says how changes get into the shopfloor tablet, and what a pull request needs.

## Branches

| Branch | What it is |
|---|---|
| `next` | Version 3, in development. **Pull requests go here.** |
| `master` | The released version (2.x until 3.0.0). Only fixes for 2.x. |

`next` and `master` are protected: changes come in by pull request, after the checks pass. Pull requests are merged with **rebase and merge**, so each commit should stand on its own, with a message that says what it does.

## Setting up

v3 has no build step. See [Developing](README.md#developing) in the README for running a working copy under cncjs.

```bash
git clone https://github.com/cncjs/cncjs-shopfloor-tablet.git
cd cncjs-shopfloor-tablet
git checkout next
npm install                        # only for the end-to-end tests
npx playwright install chromium
```

## Tests

| Command | What it does |
|---|---|
| `npm test` | Unit tests (Node.js 18+, no install). Also checks the translations and that the test plan and the tests agree. |
| `npm run test:e2e` | End-to-end tests: Chromium drives the page against a mock cncjs. |
| `npm run test:plan` | Lists how many plan cases have tests, and any that are missing. |
| `npm run mock` | Starts the mock cncjs on `http://127.0.0.1:8765/tablet/`, to try things by hand. |

### The mock cncjs

`test/e2e/mock/server.mjs` serves `src/` at `/tablet/` and the parts of the cncjs API the tablet uses. The machine is simulated in `test/e2e/mock/socket.io.js`, in the page, so each page has its own machine. Query parameters pick the scenario, e.g. `/tablet/?mock=alarm`, `?units=in`, `?joberror=6`, `?probe=fail`. The comment at the top of that file lists them all.

The mock is not Grbl. It answers like Grbl where the tablet depends on it, and is kept simple elsewhere. When the tablet starts relying on a new controller behaviour, teach the mock that behaviour first, and add a manual case for the real thing.

### The test plan

[docs/testing/test-plan.md](docs/testing/test-plan.md) lists every behaviour worth checking, with an ID such as `JOG-01`. Its **Auto** column says whether a case has an end-to-end test (E2E), a unit test (UNIT), or is manual (MAN).

A test names the cases it covers at the start of its name:

```js
test('[JOG-01] X+ with step 1 jogs 1 mm in +X', async () => { … });
```

`npm test` fails if a case marked E2E or UNIT has no such test, or a test names a case that isn't in the plan. So when you change behaviour:

1. Add or change the case in the plan.
2. If it can be automated, write the test, and mark the case E2E or UNIT.
3. If it needs a real machine or a person's eyes, mark it MAN.

Before a beta or a release, the maintainers run the plan on a real machine. A failed P1 case blocks the release.

## Translations

Texts are keyed by their English wording. After adding or changing a text:

```bash
node tools/extract-texts.mjs          # updates src/locales/en.json
node tools/extract-texts.mjs --check  # lists texts missing from translations
```

Add the translation to every file in `src/locales/`. If you don't speak a language, say so in the pull request, and a speaker can check it.

## Pull requests

The template asks for a **Summary**, the **Changes** and the **Testing**. Please:

- keep a pull request to one topic;
- name the test plan cases you ran by hand, and on what (device, browser, controller);
- add screenshots for visible changes, light and dark;
- update the [user guide](docs/README.md) when behaviour changes.

### Safety

The tablet moves real machines. A change must not send anything to the controller while that would be unsafe: during a job, during a pause (it would run in the middle of the program on resume), or in alarm (except what alarm handling needs). If a change touches what's sent, or when, say so in the pull request.

### Checks

Every pull request runs:

| Check | What it runs |
|---|---|
| `unit (node 18)`, `unit (node 20)`, `unit (node 22)` | `npm test` |
| `e2e` | `npm run test:e2e` |
| `package` | `npm pack --dry-run`: only `bin/` and `src/` are published |

All must pass before merging.

## Reporting problems

Use the [issue forms](https://github.com/cncjs/cncjs-shopfloor-tablet/issues/new/choose). If you found it while running the test plan, give the case ID.
