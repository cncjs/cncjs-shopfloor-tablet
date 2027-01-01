# Troubleshooting

## The page doesn't open

**`http://<host>:8000/tablet/` shows "Cannot GET /tablet/" or a cncjs page.**
The mount point isn't active. Check the `mountPoints` entry in `.cncrc` (the `target` must be the folder `cncjs-shopfloor-tablet` prints, ending in `src/`), and restart cncjs. See [Getting started](getting-started.md#install).

**"The cncjs server didn't provide Socket.IO".**
The page wasn't opened through cncjs. Open it from the cncjs address, e.g. `http://cnc-pi:8000/tablet/`, not from the files directly.

**It asks me to sign in, or stays empty.**
cncjs has user accounts. Sign in to the full cncjs interface first, in the same browser, then reload the tablet.

## Connecting

**No serial ports in the list.**
Check the USB cable and that the controller has power, then tap ↻.

**"Could not open /dev/ttyUSB0".**
Another program may have the port, e.g. a second cncjs, or a serial monitor. Close it and try again.

**The port says "in use".**
Another device, often the full cncjs interface, already opened it. That's fine: pick it and connect, and both share the machine.

**"The cncjs server did not provide Socket.IO" behind a proxy.**
The tablet looks for cncjs in each folder above its own address, deepest first. If your proxy hides that, tell it where cncjs is once, in the address: `https://shop.example/cnc/tablet/?root=/cnc/`. The device keeps it. To go back to searching, open the page with `?root=auto`.

## Files

**The Files tab says cncjs has no watch folder.**
Add `"watchDirectory": "/path/to/your/gcode"` to `.cncrc` and restart cncjs.

**A file I copied to the folder doesn't show.**
cncjs notices new files after a few seconds. Tap ↻.

**Upload doesn't work.**
Uploading needs cncjs 1.14.2 or later.

**"X runs 20.0 mm past the +X travel".**
With the current zero, the program would leave the machine's travel. Check the zero, the work offset, and that the program is in the units you think. The check assumes Grbl's usual homing (machine coordinates from −travel to 0). On machines set up otherwise, the check can be wrong.

## Jogging and positions

**The buttons are grey.**
Something locks them: a job running or paused, an alarm, or the machine still moving. The note next to the state says which. See [What gets locked](the-screen.md#what-gets-locked-and-when).

**Alarm after switching on, "Home, or unlock".**
Grbl with homing enabled starts in alarm, because it doesn't know where it is. Tap **Home**.

**Hold to jog does nothing.**
It's for Grbl only. On other controllers, an arrow moves one step per tap, with the setting on or off. Also check that it's on: Settings > Jogging > Hold to jog.

## Running a job

**The job stopped with "Paused by an error".**
The controller refused a line. It's red in the G-code listing, with the error. Usually the program needs a fix; see [When a line fails](files-and-jobs.md#when-a-line-fails).

**The time stays at 0:00 at the start.**
It counts from when the controller takes the first lines. That should be within a second; if it isn't, check the connection.

**The Spindle button is gone.**
It's hidden during a job, while the program is in charge of the spindle.

## Probing

**The probe light doesn't come on when I touch the probe.**
Check the wiring and the clip. On Grbl, `$6` inverts the probe input: a normally closed probe needs `$6=1`.

**"The probe input is already on".**
Something touches the probe, or the input is inverted. Check that nothing touches it, then the wiring and `$6`.

**ALARM:4 or ALARM:5.**
- **ALARM:4:** the probe was already triggered when the move started.
- **ALARM:5:** it didn't touch within the search distance.

Unlock, check the offsets, and start again from a better place. See [When something goes wrong](probing.md#when-something-goes-wrong).

**The result is a little off.**
- For a 3D probe, use the diameter it *measures* as its tip diameter, not the ball's: measure a ring or a hole you know, and compare.
- A slower *slow feed* is more exact.

## The installed app

**There's no Install option.**
Browsers install only over HTTPS. See [Install it as an app](getting-started.md#install-it-as-an-app-optional).

**The app shows "cncjs is offline".**
The cncjs server can't be reached. It comes back by itself when the server answers. If you'd rather keep the page open, choose *Stay open* in [Settings > App](settings.md#app).

**The screen still turns off during a job.**
Keeping the screen on needs HTTPS too.

## Reporting a problem

Please [open an issue](https://github.com/cncjs/cncjs-shopfloor-tablet/issues/new/choose), with:

- the tablet's version (Settings > App) and the cncjs version;
- the controller and its firmware (e.g. Grbl 1.1h);
- the device and the browser;
- what you did, what you expected, and what happened. A screenshot helps a lot.

---

Previous: [Settings](settings.md) · [Contents](README.md)
