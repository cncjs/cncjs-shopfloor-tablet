#!/usr/bin/env node
/*
 * Prints where the installed tablet UI is, for the cncjs mount point.
 *
 *   cncjs-shopfloor-tablet            the absolute path of the src/ folder
 *   cncjs-shopfloor-tablet --cncrc    a mountPoints entry to copy into ~/.cncrc
 *   cncjs-shopfloor-tablet --version  the installed version
 *
 * The UI has no server of its own: cncjs serves the src/ folder through a
 * mount point, e.g. at /tablet.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src') + '/';
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const arg = process.argv[2] || '';

if (arg === '--version' || arg === '-v') {
    console.log(version);
} else if (arg === '--cncrc') {
    console.log(JSON.stringify({ mountPoints: [{ route: '/tablet', target: src }] }, null, 2));
} else if (arg === '--help' || arg === '-h') {
    console.log(`cncjs-shopfloor-tablet ${version}

Usage:
  cncjs-shopfloor-tablet            print the path of the UI files (src/)
  cncjs-shopfloor-tablet --cncrc    print a mountPoints entry for ~/.cncrc
  cncjs-shopfloor-tablet --version  print the version

Add the mount point to ~/.cncrc, restart cncjs, then open
http://<cncjs host>:8000/tablet/`);
} else if (arg) {
    console.error(`Unknown option: ${arg} (try --help)`);
    process.exitCode = 2;
} else {
    console.log(src);
}
