# Test plan

This is the test plan for version 3 of the shopfloor tablet. It has two uses:

- **The beta run on a real machine.** Work through it before a beta or a release, and write down what you find.
- **The automated tests.** Many cases are also covered by end-to-end tests against a mock cncjs (`npm run test:e2e`) or by unit tests (`npm test`). The **Auto** column says which, and `npm run test:plan` checks that every case marked E2E or UNIT really has a test with its ID.

## How to use it

### Priorities

| Priority | Meaning | In a beta run |
|---|---|---|
| **P1** | Safety, or a blocker: wrong motion, a command at the wrong time, no way to stop, data lost. | Always, on every controller you test. |
| **P2** | A main feature doesn't work as the guide says. | Always, on the main setup. |
| **P3** | Polish: layout, wording, an edge case. | When there's time; always before 3.0.0. |

### The Auto column

| Auto | Meaning |
|---|---|
| **E2E** | An end-to-end test in `test/e2e/` runs it against the mock cncjs. |
| **UNIT** | A unit test in `test/` covers the logic. |
| **MAN** | Manual only: it needs a real machine, a real device or a person's eyes. |

E2E and UNIT cases still belong in a beta run on the machine. The mock only knows what we taught it, and a real controller may answer differently. A quick check is enough there. Spend most of the time on the MAN and P1 cases.

### Safety first

- Do the first run of each section **in the air**: no tool, or the tool well above the table, Z raised.
- Keep the **e-stop** in reach.
- Cases that move the machine say so under **Steps**. Check the travel is clear before you tap.

### Writing down results

Copy the [run record](#run-record) to an issue (or a file) for each run. For each case, mark it:

- **✓** passed;
- **✕** failed, with an issue number;
- **–** skipped, with the reason (e.g. "no mist on this machine").

A failed P1 case blocks the release.

## Run record

```
Build:        3.0.0-beta.N  (Settings > App > Version)
cncjs:        1.x.y
Server:       Raspberry Pi 4, Node xx, installed from npm pack / npm @next
Access:       http://…:8000/tablet/  and/or  https://…/tablet/ (Caddy)
Devices:      e.g. Samsung Tab S4 / Edge, installed app
              e.g. Android phone / Chrome
              e.g. desktop Chrome, as a second device
Controllers:  e.g. Grbl 1.1h on MKSK-CNC 7.1 (AnoleX 3030 Evo Pro)
              e.g. Grbl simulator, Marlin simulator
Tester, date:
```

| ID | Result | Device / controller | Notes |
|---|---|---|---|
| | | | |

## Setups

The cases refer to these setups.

| Setup | What it is |
|---|---|
| **S-Grbl** | The real machine on Grbl 1.1, with homing, limit switches, a probe input and a spindle. The main setup. |
| **S-Sim** | A Grbl simulator, for cases that would be risky or slow on the machine. |
| **S-Other** | Marlin, Smoothieware or TinyG, real or simulated. |
| **S-Tab** | Tablet in landscape, installed as an app over HTTPS. |
| **S-Phone** | Phone, portrait and landscape, in the browser. |
| **S-Two** | Two devices at once: the tablet, plus the full cncjs UI or a phone. |

Test files: put a few programs in the watch folder, in the top folder and in a subfolder two levels down (e.g. `jobs/2026/pcb`):

- a short air-cut program, about 2 minutes;
- a program with an **M6** tool change;
- a program with a line Grbl refuses (e.g. `G1 X10` with no feed before any `F`);
- a program that would leave the travel with the current zero;
- a program with a long file name.

---

## 1. Install and deploy (INS)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| INS-01 | P1 | On the dev machine, run `npm pack`. Copy the `.tgz` to the Pi and run `sudo npm install -g ./cncjs-shopfloor-tablet-*.tgz`. | The install finishes without errors. Nothing else on the Pi changes. | MAN |
| INS-02 | P2 | Run `cncjs-shopfloor-tablet` and `cncjs-shopfloor-tablet --cncrc` on the Pi. | The first prints the folder with the UI files. The second prints a `.cncrc` entry with that folder as `target`. | UNIT |
| INS-03 | P1 | Restart cncjs. Open `http://<pi>:8000/tablet/`. | The tablet loads. Settings > App > Version shows the packed version. | MAN |
| INS-04 | P2 | Open `http://<pi>:8000/tablet` (no slash at the end). | cncjs redirects to `/tablet/` and the page loads with its styles. | MAN |
| INS-05 | P2 | With the app installed, deploy a newer `.tgz`. Restart cncjs. Open the app and use it for a minute, then close and open it again. | At the latest after the second start, Version shows the new build. No mix of old and new files: no blank page, no errors. | MAN |
| INS-06 | P3 | Roll back: `sudo npm install -g cncjs-shopfloor-tablet@next`. Restart cncjs. | The published version loads again. | MAN |

## 2. Connecting (CON)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| CON-01 | P2 | Open the tablet with no saved port (new browser profile). | The connect screen lists the ports. Ports named in `.cncrc` show their name. A port open elsewhere says *in use*. | E2E |
| CON-02 | P1 | Pick the port, controller and baud rate. Tap **Connect**. | It lands on Machine (phone: Jog). The pill shows the state, e.g. *Idle*, and the port name. | E2E |
| CON-03 | P2 | Pick a port that's already open in the full cncjs UI. Connect. | The tablet shares the connection. Both show the same state. | MAN |
| CON-04 | P2 | Pick the wrong baud rate. Connect. | No crash. The state stays unknown or shows an error. Disconnect works. | MAN |
| CON-05 | P2 | With **Connect automatically** on, reload the page. | It opens the last port by itself and lands on Machine. | E2E |
| CON-06 | P2 | With **Connect automatically** off, reload. | It shows the connect screen with the last port selected. | MAN |
| CON-07 | P1 | Settings > Machine > **Disconnect**. | This device goes back to the connect screen. The full cncjs UI stays connected and the machine keeps running. | E2E |
| CON-08 | P1 | Settings > Machine > **Close port**, with the full cncjs UI open too. | The port closes for every device. The tablet shows the connect screen. | MAN |
| CON-09 | P1 | While connected and idle, unplug the USB cable (or switch off the controller). | The pill shows *Connection lost*, with **Reconnect** and **Disconnect**. | E2E |
| CON-10 | P1 | Plug the cable back in. Tap **Reconnect**. | The same port opens again. Positions show again; check them before moving. | MAN |
| CON-11 | P2 | Turn on user accounts in cncjs. Open the tablet in a browser that has never signed in. | It sends you to the cncjs login page. After signing in, it comes back to the tablet. | MAN |
| CON-12 | P3 | With accounts on, sign out in the full cncjs UI. Reload the tablet. | It sends you to the login page again, not to a broken page. | MAN |

## 3. Header and machine states (HDR)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| HDR-01 | P2 | Connect. Look at the header. | The pill shows the state and port. The tabs, **Reset** and **Full screen** are there. | E2E |
| HDR-02 | P2 | Bring the machine into each state you can: Idle, Run (job), Jog, Hold (Pause), Home (homing), Door (if wired), Alarm. | The pill shows each state. The note next to it fits, e.g. *Job running, controls locked*. | MAN |
| HDR-03 | P1 | Trigger an alarm: hit a limit switch while jogging slowly (S-Grbl), or send `$X` in an alarm-locked state on S-Sim. | The pill shows *Alarm*. **Unlock** appears next to Reset. Jogging is off; **Home** stays on. | E2E |
| HDR-04 | P1 | In alarm, tap **Unlock**. | The alarm clears and the machine is Idle. Jogging is on again. | E2E |
| HDR-05 | P1 | During a move (a long jog or a job), tap **Reset**. | The machine stops at once. Grbl reports an alarm if it was moving. The tablet shows it. | MAN |
| HDR-06 | P1 | Press the machine's **e-stop** (if it's wired to the controller) during a move. | The tablet shows the alarm or the lost connection within a second. Nothing is sent by itself afterwards. | MAN |
| HDR-07 | P3 | Tap **Full screen**. Switch to another app and back. | Full screen stays on. | MAN |

## 4. Layout (LAY)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| LAY-01 | P2 | Open on the tablet in landscape. | The Machine tab shows jogging and the run card side by side. Everything fits without scrolling. | E2E |
| LAY-02 | P2 | Open on a phone in portrait. | Tabs at the bottom: Jog, Run, MDI, Files, Probe. Settings is the icon at the top right. | E2E |
| LAY-03 | P2 | Turn the phone on its side on the Jog tab. | Positions on the left, jog buttons on the right. Nothing cut off. | MAN |
| LAY-04 | P3 | Turn the tablet to portrait, and back. | The layout switches cleanly. State, tab and open dialogs survive. | MAN |
| LAY-05 | P3 | On the phone, open each tab in each language with long words (German, Russian, Hungarian). | No text overflows its button or card. | MAN |
| LAY-06 | P3 | Make a desktop browser window narrow, then wide. | It switches between the phone and tablet layouts without reloading. | MAN |

## 5. Jogging (JOG)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| JOG-01 | P1 | Step 1 mm. Tap **X+**. *Moves the machine.* | X moves 1 mm in +X. The work and machine positions follow. | E2E |
| JOG-02 | P1 | Step 10. Tap **Y−**. *Moves.* | Y moves 10 mm in −Y. | E2E |
| JOG-03 | P2 | Step 1. Tap **Z+** three times quickly. *Moves.* | Z moves 3 mm in total. | MAN |
| JOG-04 | P1 | Step 10, slow jog feed. Tap X+, then tap the **square** at once. | The machine stops before finishing the 10 mm. | MAN |
| JOG-05 | P2 | Settings > Jogging: change the jog feeds. Jog. | The text under the buttons shows the new feeds. The machine moves at that feed. | MAN |
| JOG-06 | P2 | Units in inches (G20). Look at the steps; tap X+. | Steps are 0.001 to 1 in. The move is in inches. | E2E |
| JOG-07 | P1 | Hold to jog on (Grbl). Hold X+ for 2 s, then let go. *Moves.* | After about half a second the button lights and X moves. It stops at once on release. | MAN |
| JOG-08 | P1 | Hold to jog on. A quick tap on X+. | Exactly one step, no continuous move. | MAN |
| JOG-09 | P1 | Hold to jog on. While holding X+, switch the Wi-Fi off on the tablet. | The machine stops within half a second of travel. | MAN |
| JOG-10 | P1 | Hold to jog on. While holding, press the home button of the device (the page goes to the background). | The machine stops. | MAN |
| JOG-11 | P1 | Hold to jog: the queue never holds more than half a second of travel, and letting go cancels once. | As stated. | UNIT |
| JOG-12 | P1 | Hold to jog: after the page froze (stall), the queue restarts from now, with no backlog. | No catch-up burst of motion. | UNIT |
| JOG-13 | P2 | Turn on diagonal buttons. Tap the top-right corner button. *Moves.* | X and Y move together. | MAN |
| JOG-14 | P2 | On S-Other (Marlin): look for Hold to jog. Hold an arrow. | It moves one step only. Settings says Hold to jog needs Grbl. | MAN |
| JOG-15 | P2 | With a rotary axis (Grbl with A, or S-Sim with 4 axes): use the Z/A switch, jog A. | A shows in the positions. The right column jogs A in degrees. | MAN |
| JOG-16 | P1 | During a job (running and paused), try to jog. | Jog buttons are off. Nothing is sent. | E2E |

## 6. Zero, positions, offsets, units, home (ZRO, POS, OFS, UNT, HOM)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| ZRO-01 | P1 | Tap **Zero XY**. In the question, tap **Cancel**. Do it again and press Escape. | The question shows the values about to be replaced. Cancel and Escape send nothing. | E2E |
| ZRO-02 | P1 | Tap **Zero XY**, confirm. | X and Y work positions are 0. The machine didn't move. | E2E |
| ZRO-03 | P1 | Tap **Zero** on the Z row, confirm. Then **Zero all**, confirm. | Each zeroes only its axes, in the active offset. | MAN |
| ZRO-04 | P2 | Settings > Jogging: turn off *Confirm zeroing and X0 Y0*. Tap **X0 Y0**. *Moves.* | It moves without asking. | E2E |
| ZRO-05 | P1 | With confirmations on, tap **X0 Y0**. | The question says it moves at rapid speed at the current Z. | E2E |
| POS-01 | P2 | Tap the Z position. On the keypad: 25.4, Enter, 2, ÷. | The entry shows 12.7. | E2E, UNIT |
| POS-02 | P1 | Then **Set Z here**. | Z work position is 12.7. Nothing moved. | E2E |
| POS-03 | P1 | Tap the X position, enter 10, **Go to X**. *Moves.* | The machine moves to X = 10 in the work offset. | E2E |
| POS-04 | P3 | On the keypad, use ±, Swap and ⌫. | Each works as the guide says. | UNIT |
| POS-05 | P3 | On the keypad, use the X / Y / Z switch. | The keypad stays open and works on the other axis. | MAN |
| OFS-01 | P1 | Tap **G55**. | The machine switches to G55. The modal card shows G55; the positions show G55's values. | E2E |
| OFS-02 | P1 | In G55, Zero XY. Switch to G54. | G54 is unchanged. Zeroing changed only G55. | MAN |
| UNT-01 | P2 | Tap **in**. | G20 is sent. Positions, steps and feeds show in inches. | E2E |
| UNT-02 | P2 | Load a program that starts with G21 while the tablet is in inches. Run it to the end. | Afterwards the tablet follows the controller and shows mm. | MAN |
| HOM-01 | P1 | Tap **Home**. *Moves.* | The homing cycle runs; the pill shows Home, then Idle. | MAN |
| HOM-02 | P1 | After an alarm from a limit switch: Home. | Homing works from the alarm state. | MAN |
| HOM-03 | P1 | Tap **X0 Y0** with Z low over a clamp (in the air!). | It moves at the current Z, as the question said. (This is the guide's warning; check it's true.) | MAN |

## 7. Spindle and coolant (SPN)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| SPN-01 | P1 | Open the spindle sheet. Enter 9000. Tap **Start clockwise**. | It asks first. On OK, `M3 S9000` is sent and the spindle runs. | E2E |
| SPN-02 | P2 | Enter a speed above `$30`. | A note says the limit. Start is off. | E2E |
| SPN-03 | P2 | While running, drag the knob to a new speed and let go. | The new speed goes out without asking. Direction stays M3. | MAN |
| SPN-04 | P1 | Tap **Stop (M5)**. | The spindle stops. | MAN |
| SPN-05 | P2 | Tap **Flood**. | M8 is sent. Flood turns off and Off turns on once the controller reports it. | E2E |
| SPN-06 | P2 | Buttons follow the machine: only those that change something are on. | As in the guide's table. | UNIT |
| SPN-07 | P2 | Tap **Mist** on a controller without mist. | Grbl answers error:20. The tablet shows it; nothing else breaks. | MAN |
| SPN-08 | P1 | Start a job. Look for the spindle button. Pause the job. | The sheet is hidden during the job and while paused. Nothing can be sent. | E2E |
| SPN-09 | P1 | In alarm, or while jogging, open the sheet. | It's locked. | UNIT |
| SPN-10 | P3 | Start at 12000, close, reload, open the sheet. | 12000 is remembered on this device. | MAN |
| SPN-11 | P2 | On S-Grbl, the slider range. | It runs from `$31` to `$30`. | UNIT |

## 8. MDI and macros (MDI, MAC)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| MDI-01 | P2 | Type `G1X10` on the G-code keyboard. Tap ⏎. | It's sent. The line shows with `>` under Controller messages, with the answer below. | E2E |
| MDI-02 | P2 | Send a line Grbl refuses (e.g. `G7`). | It's red, with the explanation: *error:20 · Unsupported or invalid G-code command*. | E2E |
| MDI-03 | P3 | Look at the recent commands under the keyboard. Tap one. On a hardware keyboard, use ↑/↓. | It's put back on the command line. The arrows go through the list. | E2E |
| MDI-04 | P3 | Tap **Hide ok**, then **Clear**. | Plain `ok` lines go, then everything goes. | E2E |
| MDI-05 | P1 | In alarm, open MDI. | A red card explains the alarm, with **Home** and **Unlock**. `$` commands still work. | E2E |
| MDI-06 | P1 | During a job (running and paused), open MDI. | It's locked. Nothing can be sent. | E2E |
| MDI-07 | P3 | Tap **ABC**, type with the device's own keyboard. | The system keyboard opens. The text goes on the command line. | MAN |
| MDI-08 | P3 | Settings > MDI: Recent commands shown = 0; then **Clear history**. | The row is hidden; the history is gone. | MAN |
| MAC-01 | P2 | Tap a macro. | It shows the first lines and asks. On OK, the macro runs. | E2E |
| MAC-02 | P2 | Turn off *Confirm macros*. Tap a macro. | It runs at once. | MAN |
| MAC-03 | P2 | With a program loaded, run a macro that uses `[xmin]` etc. (e.g. go to the job center). *Moves.* | It moves to the right place: the macro gets the program's bounds. | MAN |
| MAC-04 | P3 | Make more macros than fit in a row. | **More…** shows all of them. | MAN |

## 9. Files and upload (FIL, UPL)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| FIL-01 | P2 | Open Files. | The watch folder, folders first. | E2E |
| FIL-02 | P2 | Open a folder, then one in it. Tap a part of the path; tap ‹; tap ./. | The path shows e.g. `./jobs/2026`. Each part jumps there. ‹ goes up one. ./ is the top. | E2E |
| FIL-03 | P3 | Type in **Filter files**. | The files narrow as you type, ignoring case. Folders stay. | E2E |
| FIL-04 | P3 | Switch **Date / Name**. | Sorted newest first, or by name. | E2E |
| FIL-05 | P2 | Copy a file into the watch folder from another computer. Tap ↻. | It appears. | MAN |
| FIL-06 | P1 | Tap a file, then **Load**. | cncjs loads it. The tablet switches to Machine (phone: Run). | E2E |
| FIL-07 | P1 | During a job, try to load another file. | It's not possible. The job keeps running. | E2E |
| FIL-08 | P3 | Leave the tablet in a subfolder. Reload. Then delete that folder on the Pi and reload. | It comes back to the subfolder. If the folder's gone, it shows the top. | E2E |
| FIL-09 | P2 | Remove `watchDirectory` from `.cncrc`, restart cncjs, open Files. | A message says there's no watch folder and how to set it. | MAN |
| UPL-01 | P2 | Tap **Upload**, pick one new file. | It's in the list at once and selected. | E2E |
| UPL-02 | P2 | Upload a file that's already there. Then upload it with a new one. | One file: **Replace** or Cancel. Several: it asks once, **Replace them** or **Skip them**. Each does what it says. | E2E |
| UPL-03 | P2 | Upload three files where one can't be written. | The other two arrive. The message names the one that failed. | E2E |
| UPL-04 | P2 | Inside a subfolder, look at the button. Upload. | It reads **Upload to top**. The file lands in the top folder. | E2E |
| UPL-05 | P2 | From the phone's file picker, upload a file from the phone's storage (Android) or Files (iOS). | It arrives; the size matches. | MAN |
| UPL-06 | P3 | Upload a 5 MB program. | It arrives. The tablet stays responsive. | MAN |

## 10. Toolpath (TPV)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| TPV-01 | P2 | Load a program. Look at the toolpath. | Cuts blue, rapids dashed, the amber origin cross, the red tool dot, the dashed travel box (Grbl). | MAN |
| TPV-02 | P2 | Switch **Top / 3D**. | Both views draw the same program. | MAN |
| TPV-03 | P1 | Load the program that leaves the travel. | The size line says how far past which travel, e.g. *X runs 20.0 mm past the +X travel*. | UNIT |
| TPV-04 | P2 | Zero so the program fits. Look again. | It says *fits the machine*. | MAN |
| TPV-05 | P2 | During a job. | Done parts turn green as it goes. | MAN |
| TPV-06 | P3 | Load a program with arcs and one in inches. | Both draw correctly, at the right size. | UNIT |

## 11. Running a job (RUN, OVR)

Do the first run of each in the air.

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| RUN-01 | P1 | Load the short program. Tap **Start**. *Moves.* | The job starts. Jog, zero, offsets, mm/in, MDI, files, spindle and probing lock. | E2E |
| RUN-02 | P2 | Watch the progress. | *Line N of M*, the elapsed time ticking every second, and the time left. | E2E |
| RUN-03 | P1 | Tap **Pause**, then **Resume**. | Motion stops smoothly; the spindle keeps turning. Resume continues without asking. | E2E |
| RUN-04 | P1 | Tap **Stop**. | The machine holds, then the controller resets. The job ends; the controls unlock. | E2E |
| RUN-05 | P2 | Let a job finish. | It shows *Finished in m:ss* and 100 %. The controls unlock. | E2E |
| RUN-06 | P1 | Run the M6 program. | At the M6 it pauses and names the tool. **Resume** asks if the new tool is in and measured. | E2E |
| RUN-07 | P1 | Run the program with a refused line. | The job pauses. The line is red with the error. Resume asks before continuing. | E2E |
| RUN-08 | P2 | Switch to **G-code** during a job. Scroll away. Tap **Follow**. | Marks ✓ ▸ · ✕ as the guide says. Follow returns to the running line. | MAN |
| RUN-09 | P2 | With no program loaded. | The G-code switch is off; Open Files is offered. | E2E |
| RUN-10 | P2 | Over HTTPS, start a job and leave the tablet alone for longer than its screen timeout. | The screen stays on while the job runs or is paused. | MAN |
| RUN-11 | P1 | During a job, reload the page. | The tablet comes back showing the running job, its progress, and the locks. | MAN |
| RUN-12 | P1 | S-Two: start a job in the full cncjs UI. | The tablet shows it running and locks its controls. | MAN |
| RUN-13 | P1 | S-Two: pause in the tablet; try to send M5 from the full cncjs UI's Spindle widget. | (Known cncjs behaviour.) Note what happens. The tablet must not send anything itself during the pause. | MAN |
| RUN-14 | P2 | **Unload** the program. | The run card goes back to Open Files. | E2E |
| OVR-01 | P2 | During a job, drag the feed knob to 150 % and let go. | The feed override goes out on release, not while dragging. | MAN |
| OVR-02 | P3 | Brush the slider track without touching the knob. | Nothing changes. | MAN |
| OVR-03 | P2 | Tap the feed number. | It goes back to 100 %. | MAN |
| OVR-04 | P2 | Rapid: tap 50 %. | The rapid override is 50 %. | E2E |

## 12. Probing (PRB)

Probing is Grbl only. Use a real probe with the machine in the air first. For accuracy, probe a block of known size.

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| PRB-01 | P2 | Settings > Probes: add a touch plate (thickness), a 3D probe (tip). Edit one; delete one. | Changes save. A second device sees the same probes. | MAN |
| PRB-02 | P1 | Touch the probe by hand. | The probe light on the Probe tab comes on, and off again on release. | MAN |
| PRB-03 | P1 | With *Test the connection first* on, tap Probe without touching. | It waits for the light, then continues once you touch the probe. | UNIT |
| PRB-04 | P1 | Try to probe in alarm, while jogging, with the spindle running (if set), and with the probe input already on. | It refuses each time and says why under the steps. | UNIT |
| PRB-05 | P1 | Z surface with a plate. *Moves.* | Two touches (fast, slow), retract. Z0 is the plate thickness below the touch. | E2E |
| PRB-06 | P1 | Z surface with the 3D probe. *Moves.* | Z0 is at the touch. | MAN |
| PRB-07 | P1 | Edge: left, right, front, back, with the 3D probe on a block. *Moves.* | X0 or Y0 at the edge, corrected by the tip radius. Within 0.05 mm on a known block. | MAN |
| PRB-08 | P2 | Edge with a plate and a tool diameter. *Moves.* | The zero is corrected by half the tool and the side wall. | MAN |
| PRB-09 | P1 | Corner, outside, all four corners. *Moves.* | X0 Y0 at the corner, in one run. | MAN |
| PRB-10 | P2 | Corner, inside a pocket. *Moves.* | X0 Y0 at the inside corner. | MAN |
| PRB-11 | P1 | Bore center, X and Y, on a known ring. *Moves.* | The center and the diameter. The diameter is within 0.05 mm of the ring. | E2E |
| PRB-12 | P2 | Bore with *Set the origin* off (its default). | Only measures: no offset changes. | MAN |
| PRB-13 | P1 | Start a run and tap **Stop**. | The motion holds; the run stops. The modal state (offset, units) is back afterwards. | E2E |
| PRB-14 | P1 | Probe with nothing to touch (search distance too short). *Moves.* | Grbl alarms. The run fails. Nothing after the failed step ran; no zero was set. | E2E, UNIT |
| PRB-15 | P1 | A contact reported late, or not at all. | Late: the run waits for it. Never: it fails with *the probe found no contact*. | UNIT |
| PRB-16 | P2 | Open G-code under *What happens*. | Each step is a comment. It's what gets sent. | MAN |
| PRB-17 | P2 | Probe in G55. | The result sets G55, not G54. | MAN |
| PRB-18 | P2 | In G20. | Sizes, feeds and results show in inches. The probes are unchanged in mm. | MAN |
| PRB-19 | P2 | On S-Other. | The Probe tab says probing needs Grbl. | MAN |

## 13. Settings (SET)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| SET-01 | P2 | Color mode: Follow cncjs, Light, Dark, Auto. With Follow, change the mode in the full cncjs UI. | Each applies at once. Follow picks up cncjs's mode (after a reload at the latest). | E2E |
| SET-02 | P3 | Position colors: pick green work, amber machine. Pick a color that's hard to read. | They apply in both modes separately. A warning shows for the hard-to-read color. | MAN |
| SET-03 | P2 | Steps: enter `0.05, 0.5, 5, 50`. Enter rubbish (`a, ,`). | The good list applies on the Machine tab. Rubbish is not taken: when you leave the field, the old steps come back. | MAN |
| SET-04 | P2 | Axes: hide A. | A is gone from the positions and the jog switch. | MAN |
| SET-05 | P2 | Language: pick Deutsch. | The page reloads in German. Back to Follow cncjs: the cncjs language (or the browser's). | E2E |
| SET-06 | P2 | *When cncjs is unreachable*: try each of Like cncjs, Offline page, Stay open, by stopping cncjs. | Offline page: after 30 s, then back by itself when cncjs runs again. Stay open: keeps trying. Like cncjs: follows `.cncrc`. | MAN |
| SET-07 | P3 | Settings on one device. Look on another. | Settings are per device (except probes). | MAN |
| SET-08 | P3 | Version. | Shows the build. | E2E |

## 14. Languages (I18N)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| I18N-01 | P2 | Every language file has only known texts, with the same placeholders. | As stated. | UNIT |
| I18N-02 | P2 | Every text on the page is in `en.json`. | `node tools/extract-texts.mjs --check` passes. | UNIT |
| I18N-03 | P3 | Switch through all 17 languages on the tablet and the phone. | No English left on the main tabs (except G-code words and units). Nothing breaks the layout. | MAN |
| I18N-04 | P3 | Look at plurals (e.g. upload of 1, 2, 5 files) in Russian or Czech. | The right plural form. | UNIT |

## 15. The installed app (APP)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| APP-01 | P2 | Over HTTPS (Caddy), install from the browser menu or Settings > App. | It installs and opens full screen from the home screen. | MAN |
| APP-02 | P2 | Over plain HTTP. | No install option; Settings explains it needs HTTPS. | MAN |
| APP-03 | P1 | Stop cncjs while the app is open (Offline page mode). Wait 30 s. Start cncjs. | The offline page shows, then the app comes back by itself and reconnects. | MAN |
| APP-04 | P2 | Close the app with cncjs stopped. Open it. | The offline page shows, not a browser error. | MAN |

## 16. Network and resilience (NET)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| NET-01 | P1 | Idle: switch the tablet's Wi-Fi off for 10 s, then on. | It reconnects by itself. State and positions are current again. | MAN |
| NET-02 | P1 | During a job: switch the Wi-Fi off for 30 s, then on. | The job keeps running on the server. The tablet comes back showing it, with the right progress. | MAN |
| NET-03 | P1 | Let the tablet sleep for 10 minutes while connected. Wake it. | It reconnects; the console and buttons work. No stale state. | MAN |
| NET-04 | P1 | Restart cncjs while the tablet is open. | It reconnects (with Connect automatically) or shows the connect screen. No ghost connection. | MAN |
| NET-05 | P2 | Move away until the Wi-Fi is weak (garage). Jog, run MDI. | Slower answers are OK. No command is sent twice; no button acts twice. | MAN |

## 17. Several devices (MULTI)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| MULTI-01 | P1 | S-Two: jog from the tablet. | The other device shows the move. | MAN |
| MULTI-02 | P1 | S-Two: load a file in the full cncjs UI. | The tablet shows it as loaded. | MAN |
| MULTI-03 | P2 | S-Two: change probes on the tablet. | The phone sees the change after reloading the Probe tab. | MAN |
| MULTI-04 | P2 | S-Two: Disconnect on the tablet. | The other device stays connected. | MAN |

## 18. Other controllers (CTL)

For each controller you can test: connect, jog, zero, MDI, spindle sheet, load and run the short program in the air.

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| CTL-01 | P1 | Marlin: the basic set above. | Each works. Grbl-only features (hold to jog, probing, travel box, error explanations) are absent or say they need Grbl. | MAN |
| CTL-02 | P2 | Smoothieware: the basic set. | As for Marlin. | MAN |
| CTL-03 | P2 | TinyG: the basic set. | As for Marlin. | MAN |

## 19. Running under a subpath (ROOT)

The tablet finds where cncjs is by itself: it tries each folder above the page, deepest first, until one serves the Socket.IO client. `?root=/cnc/` in the address overrides that on a device, `?root=auto` goes back to searching.

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| ROOT-01 | P1 | The usual mount, `/tablet`. | Works as before. | E2E, UNIT |
| ROOT-02 | P2 | Mount it deeper: `--mount /ui/tablet:…`. Open `/ui/tablet/`. | It connects, lists files and runs MDI. | E2E, UNIT |
| ROOT-03 | P2 | Behind a proxy that strips a prefix: Caddy `handle_path /cnc/* { reverse_proxy localhost:8000 }`. Open `/cnc/tablet/`. | It connects, lists files, runs MDI. The "full cncjs interface" link points to `/cnc/`. | E2E, UNIT |
| ROOT-04 | P2 | cncjs itself on a subpath (with cncjs's subpath support), tablet mounted under it, e.g. `/cnc/tablet/`. | It connects, lists files, runs MDI. Sign-in with accounts on returns to the tablet. | MAN |
| ROOT-05 | P3 | Open the tablet with `?root=/cnc/`, then reload without it. Then open it with `?root=auto`. | The override is kept on this device across reloads; `?root=auto` goes back to finding cncjs by itself. | E2E, UNIT |

## 20. Usability and accessibility (UX)

| ID | P | Steps | Expected | Auto |
|---|---|---|---|---|
| UX-01 | P2 | Use every main button with a gloved finger or a thumb. | Easy to hit; nothing is triggered by brushing past. | MAN |
| UX-02 | P3 | Dark mode in a dim shop; light mode in daylight. | Everything readable. | MAN |
| UX-03 | P3 | Turn on the screen reader (TalkBack or VoiceOver). Go through Machine and Probe. | Buttons and fields have names. (Known gap: the probe size fields.) | MAN |
| UX-04 | P3 | No browser errors in the console during a full run of this plan (desktop, DevTools open). | None. | E2E |
