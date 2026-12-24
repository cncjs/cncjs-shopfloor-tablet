# Spindle and coolant

The **Spindle** button on the modal state card opens a sheet to run the spindle and the coolant by hand: to warm up the spindle, check a tool, or blow chips away.

It is hidden during a job, and locked while the machine is busy or in alarm. During a job the program is in charge of the spindle.

## Start the spindle

**1. Open the sheet and set the speed.** Type it, or drag the knob. On Grbl, the slider runs from `$31` to `$30` (the controller's lowest and highest speed).

![The sheet, spindle off](images/spindle-off.png)

**2. Tap Start clockwise (M3).** The tablet asks first, because a spinning tool is dangerous:

![Start the spindle?](images/spindle-confirm.png)

**3. Confirm.** The spindle starts, and the sheet shows it.

![The sheet, spindle running and flood on](images/spindle-running.png)

## While it runs

- **Change the speed** by dragging the knob and letting go, or by typing a new speed and pressing Enter. It is sent at once, without asking. The direction stays as it is.
- **Stop (M5)** stops the spindle.

## Coolant

- **Flood (M8)** and **Mist (M7)** switch each one on.
- **Off (M9)** switches all coolant off.

Mist needs a controller built with it. Grbl answers `error:20` otherwise.

## The buttons follow the machine

Only the buttons that would change something are on:

| The machine… | Start | Stop | Flood | Mist | Off |
|---|---|---|---|---|---|
| spindle off, no coolant | ✓ | | ✓ | ✓ | |
| spindle running, flood on | | ✓ | | ✓ | ✓ |

After a tap, the buttons wait until the machine reports the change (about half a second), so a second tap can't send the command twice.

The tablet remembers the last speed you started with, on each device.

---

Previous: [Files and running a job](files-and-jobs.md) · Next: [MDI and macros](mdi-and-macros.md) · [Contents](README.md)
