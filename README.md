# cncjs-shopfloor-tablet

**A touch screen for your CNC machine.** The shopfloor tablet puts what you need at the machine on a phone or a tablet: jog, set your zero, probe, load a program and run it, with big buttons and digits you can read from a step away. It works with [cncjs](https://github.com/cncjs/cncjs), next to its full interface.

<p align="center">
  <img src="docs/images/readme-tablet.png" alt="The Machine tab on a tablet in landscape: positions, jog buttons, the loaded program with its toolpath, Start and the overrides" width="70%">
  &nbsp;
  <img src="docs/images/readme-phone.png" alt="The Jog tab on a phone in portrait" width="20%">
</p>

## Why

The full cncjs interface is made for a desk: many widgets, small targets, a mouse. At the machine you stand, often with dusty hands, and cncjs may run on a Raspberry Pi in a cabinet. The shopfloor tablet is the part of cncjs you need there, sized for fingers:

- **Set up at the machine.** Jog, zero and probe where you can see the tool, instead of walking back and forth to a computer.
- **Run and watch from anywhere in the shop.** Start, pause and follow a job from a tablet on the enclosure, or the phone in your pocket.
- **Hard to get wrong.** Controls lock while a job runs or is paused, zeroing and starting the spindle ask first, and a dropped connection stops a held jog within half a second.
- **One machine, many screens.** It runs next to the full cncjs interface, not instead of it, and every screen sees the same machine.

**New here? Read the [user guide](docs/README.md)**: installing, the screen, jogging, running jobs, probing and settings, with screenshots.

> **Version 3 is in alpha.** It is a rebuild with phone and tablet layouts, light and dark color modes, and support for installing it as an app. Try it, and tell us what works and what doesn't: see [Feedback](#feedback).
>
> The current stable release is **v2.0.1**: see the [`v2` branch](https://github.com/cncjs/cncjs-shopfloor-tablet/tree/v2) and the [releases](https://github.com/cncjs/cncjs-shopfloor-tablet/releases). `npm install` without a tag still installs v2.

## What's in it

- **Two layouts.** On a phone: Jog, Run, MDI, Files and Probe as tabs in a bottom bar. On a tablet in landscape: jog and run side by side on one Machine tab, with the other tabs in the header.
- **Jog.** Work and machine positions with large digits, work offsets G54–G59, step sizes in mm or inches, diagonal buttons, rotary axes A, B and C, and Home, X0 Y0 and zeroing with optional confirmations. Tap a position to set it, or to go to it, with a small calculator. On Grbl, Hold to jog (Settings > Jog) moves while you hold an arrow, in short pieces, so the machine stops within half a second of travel if the connection drops.
- **Run.** Start, pause, resume and stop, progress and time left, feed, spindle and rapid overrides, the modal state, and a top and 3D view of the toolpath. On Grbl it checks the program against the machine's travel. A G-code listing follows the job: lines answered by the controller, lines sent and waiting, lines still to come, and failed lines in red.
- **Files.** Browse the cncjs watch folder and its subfolders, load a program from any of them, and upload files (several at once) to the top of the watch folder. The tab reopens the folder you used last.
- **MDI.** A command line with a G-code keyboard, command history, cncjs macros, and the controller's messages, with Grbl errors and alarms explained.
- **Probe.** Z surface, edges, corners (outside the stock or inside a pocket) and bore centers, with your touch plate, 3D probe or needle set up once. A picture and a step list show what will happen; every touch is made twice, fast and then slowly, and the result can set the work offset. See [Probing](#probing).
- **Settings.** Color mode (follows cncjs, or light, dark or system), position and message colors, jog steps and feeds, confirmations, and what to show when cncjs can't be reached. Full screen is a button in the header; it stays on after switching apps. While a job runs or is paused, the screen stays on (needs HTTPS, see installing as an app).
- **App install.** Over HTTPS it can be installed as an app (PWA). When the cncjs server goes away, it shows an offline page and comes back by itself.

## Requirements

- cncjs **1.14.2** or later. Uploading files and the offline page setting in `.cncrc` need it.
- A controller supported by cncjs. The alpha is tested mostly with **Grbl 1.1** and some with Marlin. Smoothieware and TinyG should work but are untested; please report what you find.
- A current browser: Chrome, Edge, Firefox or Safari on a phone, tablet or desktop.

## Installing

1. Install the alpha on the computer that runs cncjs (e.g. the Raspberry Pi):

   ```bash
   npm install -g cncjs-shopfloor-tablet@next
   ```

   Use the same Node.js and npm as cncjs. If global installs need root on your system, use `sudo`.

2. Find where the UI files went, and get a ready-made `.cncrc` entry:

   ```bash
   cncjs-shopfloor-tablet          # prints the path of the UI files
   cncjs-shopfloor-tablet --cncrc  # prints a mountPoints entry
   ```

3. Add the mount point to `.cncrc` in the home folder of the user that runs cncjs. If you already have a `mountPoints` list, add the entry to it:

   ```json
   {
     "watchDirectory": "/home/pi/gcode",
     "mountPoints": [
       { "route": "/tablet", "target": "/usr/lib/node_modules/cncjs-shopfloor-tablet/src/" }
     ]
   }
   ```

   Use the path that `cncjs-shopfloor-tablet` printed as `target`. `watchDirectory` is the folder the Files tab shows. Instead of `.cncrc` you can also start cncjs with `--mount /tablet:<path>`.

4. Restart cncjs and open `http://<cncjs host>:8000/tablet/` on the phone or tablet.

If cncjs has user accounts enabled, sign in to cncjs first; the tablet UI uses the same session.

To update later, run `npm install -g cncjs-shopfloor-tablet@next` again and reload the page. To go back to v2, run `npm install -g cncjs-shopfloor-tablet@latest`; the mount point stays the same.

### Installing it as an app

Browsers only install a page as an app over HTTPS (or on `localhost`). On a plain `http://<host>:8000` address the UI works in the browser, but has no install option.

Put cncjs behind a reverse proxy with HTTPS, such as [Caddy](https://caddyserver.com), and open the page through it, e.g. `https://cnc-pi/tablet/`. Then use the browser's "Install app" or "Add to home screen", or Settings > App > Install. For a quick test on one tablet you can instead mark the plain address as secure in Chrome or Edge under `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.

The installed app shows an offline page while the cncjs server can't be reached. It does not cache the UI's files, so an update shows up with a normal reload.

## Probing

1. **Set up your probes once**, in Settings > Probes: a touch plate or block, a 3D touch probe, or a conductive needle, with its size (plate thickness, tip diameter), feeds and distances. Sizes, feeds and results show in the machine's units (G20 or G21), like the positions on the Jog tab. The probes are kept on the cncjs server (in `.cncrc`, under `state.probe`), so every device sees the same ones.
2. **On the Probe tab**, choose the probe and the operation: Z surface, Edge, Corner or Bore center, and its details (which edge or corner, the size of the hole or pocket, the tool diameter for a plate). The picture shows where to put the probe before you start, the moves and touches, and where the origin goes.
3. **Check the probe light** next to Edit probe: it turns on while the probe or plate is touched. Probes set up with "Test the connection first" need a touch before each run.
4. **Probe.** Probing starts only when the machine is idle, the spindle is off and the probe input is not active already. Each step gets a check when the machine has done it; Stop holds the motion. The result shows the measured values and, if chosen, sets the work offset.

Each touch is made twice: a first pass finds the surface, the probe backs off by the release distance, waits a moment, and touches again slowly. Only the slow touch is measured. Offsets are set from the point where the probe touched, as Grbl reports it, and the probe retracts to a distance measured from that point too.

## Known limitations of the alpha

- **Probing on Grbl only**, for now. A tool setter and tool length measurement come later.
- **Travel check on Grbl only.** The outline of the machine's travel in the toolpath view, and the check whether a program fits, use Grbl's `$130`–`$132` and assume the default homing setup (machine coordinates from `-max` to `0`). Marlin, Smoothieware and TinyG get no outline and no check, because cncjs doesn't read their travel limits.
- **Files: folders are read-only.** You can browse subfolders of the watch folder and load from them, but uploads go to the top folder, files can't be renamed, moved or deleted, and folders can't be created or deleted. This needs a change in cncjs.
- **No "start at line"** and no pinch zoom in the toolpath view yet.

## Feedback

Please [open an issue](https://github.com/cncjs/cncjs-shopfloor-tablet/issues/new/choose): there are forms for bug reports and for general feedback on the alpha. Tell us your cncjs version, controller and firmware, and the device and browser you use. Screenshots help a lot.

## Developing

v3 has no build step. The browser loads the files in `src/` as they are, so cncjs can serve a working copy directly.

1. Clone the repository and check out the `next` branch.
2. In your `~/.cncrc`, add a mount point for the working copy:

   ```json
   {
     "mountPoints": [
       { "route": "/tablet", "target": "/path/to/cncjs-shopfloor-tablet/src/" }
     ]
   }
   ```

3. Restart cncjs and open `http://<host>:8000/tablet/`. After changing a file, reload the page.

Pull requests go to the `next` branch; see [CONTRIBUTING.md](CONTRIBUTING.md).

### Tests

There are three kinds:

- **Unit tests** for the logic, with Node.js 18 or later and nothing to install. They also check that the [test plan](docs/testing/test-plan.md) and the tests agree.
- **End-to-end tests** that drive the page in Chromium against a mock cncjs (`test/e2e/mock/`). They need Playwright: `npm install`, then `npx playwright install chromium`.
- **The manual [test plan](docs/testing/test-plan.md)**, for a real machine before a beta or a release.

```bash
npm test                 # unit tests
npm run test:e2e         # end-to-end tests
npm run test:plan        # which plan cases have tests
npm run mock             # the mock cncjs on http://127.0.0.1:8765/tablet/, to look around
```

To run a single file: `node --test test/connection.test.js` or `node --test test/e2e/jog.e2e.mjs`. To watch the browser: `HEADED=1 npm run test:e2e`. To use an installed Chrome instead of Playwright's: `CHROME_PATH=/usr/bin/google-chrome`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for how pull requests are checked.

## Credits

cncjs-shopfloor-tablet was created by cheton; versions 1 and 2 were written mostly by Mitch Bradley. See the [contributors](https://github.com/cncjs/cncjs-shopfloor-tablet/graphs/contributors) for everyone who helped.

Version 3 is written by Thor Schueler. It reuses ideas and code from Mitch Bradley's [WebUI-tablet-extension](https://github.com/MitchBradley/WebUI-tablet-extension) for FluidNC, and layout ideas from [cncjs-raspi-tablet](https://github.com/chrisrossx/cncjs-raspi-tablet) by chrisrossx.

## License

MIT
