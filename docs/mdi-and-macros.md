# MDI and macros

The MDI tab is a command line for the controller: send a line of G-code or a `$` command, and see what comes back.

![The MDI tab](images/mdi.png)

## Send a command

1. **Type the command** with the G-code keyboard: letters on the left, numbers on the right.
2. **Tap ⏎** to send it.
3. **Read the answer** under *Controller messages*.

Need a letter the keyboard doesn't have? **ABC** switches to the device's own keyboard.

Commands you sent show as buttons under the keyboard. Tap one to put it back on the command line. On a hardware keyboard, the arrow keys go through the same list.

## Controller messages

- **Your commands** start with `>`.
- **The controller's answers** follow, e.g. `[GC:G0 G54 G17 …]` for `$G`.
- **Errors and alarms** are red, and on Grbl they are explained: `error:20 · Unsupported or invalid G-code command`.

**Hide ok** hides the plain `ok` lines. **Clear** empties the list. The colors of commands and answers can be changed in [Settings > MDI](settings.md#mdi).

## Useful commands (Grbl)

| Command | What it does |
|---|---|
| `$G` | shows the modal state |
| `$#` | shows the work offsets, G28/G30 and the last probe |
| `$$` | lists the settings |
| `$H` | homes |
| `$X` | clears an alarm lock (unlock) |
| `G0 X0 Y0` | moves to the work origin |
| `G10 L20 P1 Z0` | sets Z zero here, in G54 |

## Macros

The macros you made in the full cncjs interface show under the keyboard. Tap one to run it.

By default the tablet shows the first lines of the macro and asks before it runs. You can turn that off in [Settings > MDI](settings.md#mdi): *Confirm macros*.

**More…** shows all macros, when they don't fit in one row.

## In alarm

When the machine is in alarm, a red card at the top explains why, with **Home** and **Unlock**:

![The MDI tab in alarm](images/mdi-alarm.png)

`$` commands still work in alarm, e.g. `$$` to check a setting.

## During a job

MDI is locked while a job runs or is paused: a command sent during a pause would run in the middle of the program when it resumes.

## On a phone

On a phone the keyboard takes the lower half, the messages the upper half.

![MDI on a phone](images/phone-mdi.png)

---

Previous: [Spindle and coolant](spindle-and-coolant.md) · Next: [Probing](probing.md) · [Contents](README.md)
