# The screen

The tablet picks one of two layouts by itself, from the size of the screen:

- **Tablet** (landscape, enough height): jogging and running side by side on one **Machine** tab.
- **Phone** (or a narrow window): one thing at a time, with tabs in a bar at the bottom.

Everything else is the same in both.

## The tablet layout

![The Machine tab, with numbered parts](images/tour-machine.png)

| | What it is |
|---|---|
| **1** | **Machine state** and the port, e.g. *Idle · Grbl · AnoleX 3030 Pro*. See [Machine states](#machine-states). |
| **2** | **Tabs**: Machine, MDI, Files, Probe, Settings. |
| **3** | **Reset**: stops everything at once (Grbl's soft reset). Always there while connected. |
| **4** | **Full screen**. It stays on when you switch apps and come back. |
| **5** | **Work offset**: G54 to G59. Tapping one switches the machine to it. |
| **6** | **Positions**: the work position in large digits, the machine position (MPos) below. Tap a position to set it or go to it. |
| **7** | **Home, X0 Y0, Zero XY, Zero all.** |
| **8** | **Step size** and **mm / in**. |
| **9** | **Jog buttons.** The square in the middle stops a jog. |
| **10** | **Modal state**: what the controller is set to (G0/G1, offset, plane, units, spindle, coolant, tool, feed, speed). |
| **11** | **Spindle**: opens the [spindle and coolant](spindle-and-coolant.md) sheet. |
| **12** | **The loaded program**, with Unload. Without a program: Open Files. |
| **13** | **Toolpath or G-code**: a picture of the program, or its listing. |
| **14** | **Progress** and **Start / Pause / Resume / Stop**. |
| **15** | **Overrides**: feed, spindle and rapid. |

## The phone layout

On a phone, the Machine tab is split in two: **Jog** and **Run**. The tabs are at the bottom; Settings is the icon at the top right.

| Jog | Run |
|---|---|
| ![The Jog tab on a phone](images/phone-jog.png) | ![The Run tab on a phone](images/phone-run.png) |

Turned on its side, the phone shows the positions on the left and the jog buttons on the right.

## Machine states

The pill at the top left always shows what the machine is doing.

| State | Meaning |
|---|---|
| **Idle** | Ready. |
| **Run** | Moving: a job, or a move you sent. |
| **Jog** | Jogging. |
| **Hold** | Stopped by a feed hold, an M0/M1 in the program, a tool change or an error. **Resume** continues. |
| **Door** | The safety door is open. |
| **Home** | Homing. |
| **Alarm** | The controller stopped and needs attention, e.g. a limit switch. See below. |
| **Offline** | Not connected to a machine. |
| **Connection lost** | The port went away (cable, power). |

Next to the pill, a short note says what matters right now: *Job running, controls locked*, *Home, or unlock*, and so on.

## Alarm

In alarm, the header shows **Unlock** next to Reset, and most controls are off.

![An alarm: Unlock in the header](images/alarm.png)

1. **Find out why.** The MDI tab explains the alarm (e.g. *ALARM:1, Hard limit*).
2. **Fix the cause**, e.g. jog off the limit switch.
3. **Home** if the position may be lost. That's the safe choice after a limit switch or a reset during a move.
4. Or **Unlock**, if you are sure the position is still right.

## What gets locked, and when

Some controls switch off while they would be unsafe or ignored.

| While… | Locked |
|---|---|
| **a job runs or is paused** | jogging, zeroing, setting positions, offsets, mm/in, MDI, loading files, the spindle sheet, probing |
| **in alarm** | everything that moves, except Home; MDI still takes `$` commands |
| **the machine is busy** (Run, Jog, Home) | starting another move, probing, the spindle sheet |

Why lock during a *paused* job? Anything sent during a pause runs in the middle of the program when you resume. A spindle stop sent during a pause, for example, would stop the spindle in the middle of the next cut.

## Light and dark

The tablet follows the color mode of the full cncjs interface. You can choose otherwise per device in [Settings](settings.md#appearance).

![The Machine tab in light mode](images/tablet-light.png)

## When the connection drops

If the port goes away, the tablet says so and offers **Reconnect** (the same port) or **Disconnect**.

![Connection lost](images/connection-lost.png)

Check the machine before you reconnect: if it was moving, its position may be off.

If the **cncjs server** itself goes away (switched off, Wi-Fi gone), the tablet keeps trying. Depending on [Settings > App](settings.md#app), it shows an offline page after 30 seconds and comes back by itself.

## Controllers

The tablet speaks to every controller cncjs supports: Grbl, Marlin, Smoothieware and TinyG. Some features need Grbl:

| Feature | Grbl | Others |
|---|---|---|
| Jogging, zeroing, running jobs, MDI, spindle sheet | ✓ | ✓ |
| Hold to jog | ✓ | |
| Probing | ✓ | |
| Travel outline and fit check | ✓ | |
| Alarm and error explanations | ✓ | |

---

Previous: [Getting started](getting-started.md) · Next: [Jogging and zeroing](jogging.md) · [Contents](README.md)
