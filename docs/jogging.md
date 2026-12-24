# Jogging and zeroing

## Jog

1. **Pick a step**: 0.01, 0.1, 1 or 10 mm (in inches: 0.001 to 1).
2. **Tap an arrow.** The machine moves one step.
3. **Tap again** for the next step. Taps in a row add up.

The **square** in the middle stops a jog at once.

The jog feed is shown under the buttons, e.g. *Jog feed 1000 mm/min, Z 300 mm/min*. You can change it, and the steps, in [Settings > Jogging](settings.md#jogging).

### Hold to jog (Grbl)

With **Settings > Jogging > Hold to jog** on, holding an arrow moves the machine until you let go. A quick tap still moves one step.

- Hold for about half a second: the move starts, and the button lights up.
- Let go: the machine stops at once.

It is built to stop safely: the tablet sends the move in short pieces, never more than half a second ahead. If the Wi-Fi drops while you hold, the machine stops within half a second of travel. It also stops when the page goes to the background, on an alarm, or when a job starts.

### Diagonals

**Settings > Jogging > Diagonal jog buttons** adds four corner buttons that move X and Y together. Watch both axes when you use them.

## Millimeters or inches

**mm / in** next to the steps switches the **controller** to G21 or G20, the same as typing it in MDI. Positions, steps and feeds follow.

![The positions in inches](images/jog-inches.png)

> Your CAM program decides the units of a job: most programs start with G20 or G21 themselves. The switch is for jogging and setting up.

## Home and X0 Y0

- **Home** runs the homing cycle (`$H` on Grbl). Use it after switching on, and after an alarm.
- **X0 Y0** moves to the work origin at **rapid speed, at the current Z height**. Raise Z first if anything is in the way.

## Zero

The **Zero** button on a row sets that axis's work position to 0 where the tool is now. **Zero XY** and **Zero all** do the same for several axes.

Zeroing changes the active work offset (G54 to G59) and doesn't move anything.

By default the tablet asks first, and shows the values you are about to replace:

![The Zero XY confirmation](images/zero-confirm.png)

You can turn the question off in [Settings > Jogging](settings.md#jogging): *Confirm zeroing and X0 Y0*.

## Set a position, or go to one

Tap a **position** to open the keypad. With it, you can either **set** the axis to a value (*Set X here*) or **move** there (*Go to X*).

**1. Tap the position.** The keypad opens with the current value.

![The set or go keypad](images/set-1-open.png)

**2. Enter the value.** The keypad is an RPN calculator, like on the old tablet: type a number, **Enter**, the next number, then the operation. Here, *25.4 Enter 2 ÷* gives 12.7, half an inch in millimeters.

![The keypad after 25.4 Enter 2 ÷](images/set-2-calc.png)

**3. Set or go.**

- **Set X here** makes the tool's current spot X = 12.7 in the active offset. Nothing moves.
- **Go to X** moves the machine to X = 12.7.

![X after Go to X](images/set-3-moved.png)

The **X / Y / Z** switch at the top changes the axis without closing the keypad. **±** changes the sign, **Swap** swaps the last two numbers, **⌫** deletes a digit.

## Work offsets

**G54** to **G59** at the top switch the machine to another work offset. Each one keeps its own zero, which is handy for several parts or fixtures on one table.

Zeroing, setting and probing always act on the offset that is active.

## Rotary axes

If the controller reports an A, B or C axis, it shows up in the positions. The right-hand jog column gets a switch for which axis it moves: Z or the rotary axis.

![Four axes: X, Y, Z and A, with the Z / A switch](images/jog-rotary.png)

Rotary steps are in degrees (1, 5, 15, 90 by default), with their own feed in degrees per minute. An axis you don't use can be hidden in [Settings > Machine](settings.md#machine).

---

Previous: [The screen](the-screen.md) · Next: [Files and running a job](files-and-jobs.md) · [Contents](README.md)
