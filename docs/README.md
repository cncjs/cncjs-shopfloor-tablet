# cncjs shopfloor tablet: user guide

The shopfloor tablet is a touch screen for [cncjs](https://github.com/cncjs/cncjs). You run it on a phone or a tablet next to the machine: jog, set your zero, load a program, run it, and probe, without the full cncjs interface.

![The Machine tab on a tablet](images/tablet-dark.png)

## Where to start

- **New here?** Read [Getting started](getting-started.md): install it, open it, connect.
- **Know cncjs already?** Skim [The screen](the-screen.md), then go straight to what you need.
- **Something not working?** See [Troubleshooting](troubleshooting.md).

## Contents

1. [Getting started](getting-started.md): requirements, installing, connecting, installing as an app
2. [The screen](the-screen.md): the two layouts, the header, machine states, what gets locked when
3. [Jogging and zeroing](jogging.md): steps, units, hold to jog, setting and going to positions, work offsets
4. [Files and running a job](files-and-jobs.md): folders, uploads, the toolpath, the G-code listing, pause and stop, tool changes
5. [Spindle and coolant](spindle-and-coolant.md)
6. [MDI and macros](mdi-and-macros.md): the command line, messages, alarms
7. [Probing](probing.md): setting up a probe, Z, edges, corners, bores
8. [Settings](settings.md): colors, jogging, languages, what happens when cncjs goes away
9. [Troubleshooting](troubleshooting.md)

## A few things to know first

- **It is a second screen, not a replacement.** The full cncjs interface stays where it is. Both can be open at the same time, and see the same machine.
- **It works with any controller cncjs supports**, but it is built and tested mostly on **Grbl 1.1**. Probing, the travel check and hold to jog are Grbl only. See [The screen](the-screen.md#controllers).
- **Each device keeps its own settings**: colors, steps, language. Probes are the exception: they are kept on the cncjs server, so every device sees the same ones.

> The screenshots show a tablet in landscape (1138 × 712) and a phone (390 × 844), mostly in dark mode. Your screen may look a little different, but the controls are the same.

**Testing a beta?** The [test plan](testing/test-plan.md) lists what to check on a real machine, and how to report what you find.
