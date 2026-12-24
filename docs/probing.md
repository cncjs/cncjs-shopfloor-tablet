# Probing

The Probe tab finds a surface, an edge, a corner or the center of a hole, and can set your work zero from it. You set up your probe once; after that, a probe run is: choose, check the picture, tap Probe.

> **Grbl only**, for now. The probe must be wired to the controller's probe input, so that the probe light on the Probe tab comes on when you touch it.

## How a touch works

Every touch is made **twice**:

1. **Fast pass:** the probe moves towards the surface until it touches, at most the *search distance*.
2. **Back off** by the *release distance*, just enough to free the probe.
3. **Wait** a moment (the *pause*), so the probe settles.
4. **Slow pass:** it touches again slowly. **Only this touch is measured.**
5. **Retract** to a set distance from the touch.

Offsets and retracts are measured from the point where the probe touched, as the controller reports it. That makes them exact, whatever the machine was doing when it stopped.

## Set up a probe

Probes are set up once, in **Settings > Probes**, and kept on the cncjs server, so every device sees the same ones.

![Settings > Probes](images/settings-probes.png)

Tap **Add probe**, or **Edit** on one you have.

<img src="images/probe-editor.png" alt="The probe editor" width="380">

### Kind

| Kind | What it is | Can do |
|---|---|---|
| **Touch plate or block** | a metal plate you lay on the stock, touched by the tool | Z surface, Edge |
| **3D touch probe** | a probe in the spindle, with a ball tip | Z surface, Edge, Corner, Bore center |
| **Conductive needle** | a thin insulated pin, touching metal stock directly | Z surface, Edge, Corner, Bore center |

### Size

- **Plate:** the **thickness**: from the stock's surface to where the tool touches. For edges, the **side wall**: from the face the tool touches to the stock, when the plate leans against an edge. Use 0 if the tool touches the stock's side itself.
- **3D probe and needle:** the **tip diameter**. Use what it *measures*, which can be a little less than the ball, because the probe takes a moment to trigger.

### Used for

The operations this probe offers on the Probe tab. Switch off the ones you never use with it.

### Probing

| Setting | What it does | Default |
|---|---|---|
| **Feed** | the fast pass | 100 mm/min |
| **Slow feed** | the measuring pass. Slower is more exact. | 25 mm/min |
| **Search distance** | how far the fast pass looks (Z, edges, outside corners) | 15 mm |
| **Release distance** | how far to back off before the slow pass | 1 mm; ¾ of the tip for a 3D probe |
| **Pause** | the wait before the slow pass | 0.5 s |
| **Retract** | where the probe ends up, from the touch | 5 mm |
| **Move feed** | for moves around an outside corner, at probing depth | 500 mm/min |

Bores and pockets search by the size you give on the Probe tab, not by the search distance.

### Safety

- **Test the connection first:** before each run, you touch the probe (or the plate to the tool) and the tablet waits until it sees the probe light. Good for plates with a clip that can come off.
- **Metal workpieces only:** a reminder before each run, for a needle.
- **Spindle must be off:** probing is refused while the spindle runs. On by default.
- **Switch:** normally open or normally closed. Most plates and many 3D probes are normally open.

## The Probe tab

![The Probe tab, with numbered parts](images/tour-probe.png)

| | What it is |
|---|---|
| **1** | **The probe** to use. |
| **2** | **The operation**: Z surface, Edge, Corner, Bore center. |
| **3** | **The picture**: where to put the probe before you start, the moves and touches, and where the zero goes. |
| **4** | **The work offset** to set. |
| **5** | **Set the origin**: on, the result sets the zero; off, the run only measures. |
| **6** | **What happens**: every step in words. The G-code is underneath. |
| **7** | **What's missing** before you can start, e.g. the connection test. |
| **8** | **Probe** starts the run. |
| **9** | **Edit probe** opens the probe's settings. |
| **10** | **The probe light**: on while the probe is touched. |

The tab remembers your last probe, operation and sizes, on each device.

On a phone, the picture and the choices come first, and *What happens* and Probe below them. Scroll down to start.

<img src="images/phone-probe.png" alt="The Probe tab on a phone" width="300">

## Check the probe light

Before the first run of the day, touch the probe (or the plate to the tool) and watch the light next to Edit probe:

![The probe light on](images/probe-light.png)

No light? Check the wiring before you probe. A probe that doesn't trigger will push into the stock.

## A run, step by step

**1. Choose** the probe and the operation, and check the picture.

**2. Put the probe where the picture shows**, by jogging. For a Z surface: above the stock, within the search distance.

**3. Tap Probe.** The tablet asks, and says what will happen to your zero:

![The confirmation before a run](images/probe-run-1-confirm.png)

**4. Hands off.** Each step gets a ✓ when the machine has done it. **Stop** holds the motion; **Reset** in the header stops everything.

![A run, half done](images/probe-run-2-running.png)

**5. Read the result.** The measured values show under *Result*, and, if *Set the origin* was on, the zero is set.

![The result](images/probe-run-3-done.png)

## The operations

### Z surface

Finds the top of the stock and sets **Z0** there.

- **With a plate:** lay it on the stock, put the tool above it, probe. The zero goes to the stock's surface: the plate's thickness below the touch.
- **With a 3D probe:** put the tip above the stock. Z0 goes to the touch.

![Z surface with a touch plate](images/probe-plate-z.png)

> With a 3D probe, Z0 is where the *probe* touched. For cutting, set Z again with the tool afterwards (e.g. with a plate), since the tool's length differs from the probe's.

### Edge

Finds one side of the stock and sets **X0** or **Y0** there.

1. Choose the edge: **Left, Right, Front** or **Back**.
2. Put the probe **beside the stock, at probing depth** (below the top), within the search distance.
3. Probe. The zero goes to the edge, corrected by the tip's radius.

![The left edge with a 3D probe](images/probe-edge.png)

With a **plate**, lean it against the edge, touch it with the side of the tool, and enter the **tool diameter**: the tablet corrects for half of it, and for the plate's side wall.

![The front edge with a plate](images/probe-plate-edge.png)

### Corner, outside the stock

Finds a corner and sets **X0 Y0** there, in one run.

1. Choose the corner: **Front left**, **Front right**, **Back left** or **Back right**, and **Outside the stock**.
2. Put the probe **outside the corner, diagonally off it, at probing depth**.
3. **Move along the side** is how far the probe travels along each side before it touches. 10 mm is fine for most stock.
4. Probe. It touches one side, moves around the corner, touches the other.

![An outside corner](images/probe-corner-outside.png)

### Corner, inside a pocket

The same, for the inside corner of a pocket or a frame.

1. Choose the corner and **Inside a pocket**.
2. Enter the **pocket width**, roughly: the tablet searches by it.
3. Put the probe **in the pocket, near that corner, at probing depth**.

![A corner inside a pocket](images/probe-corner-pocket.png)

### Bore center

Finds the center of a hole, and measures its diameter.

1. Choose the axes: **X**, **Y** or **X and Y**.
2. Enter the **hole diameter**, roughly. The search goes a little beyond it.
3. Put the probe **in the hole, at probing depth**. Anywhere inside works; near the middle is quickest.
4. Probe. It touches both sides in X, moves to the middle, then does the same in Y.

![A bore center](images/probe-bore.png)

The result shows the center and the diameter, and how far the diameter is from what you entered. *Set the origin* is off by default for bores: switch it on to put X0 Y0 at the center. The tab remembers the choice for each operation.

## The G-code

Open **G-code** under *What happens* to see exactly what will be sent. Each step is a comment, so you can read along.

![The G-code of a run](images/probe-gcode.png)

## When something goes wrong

If the probe doesn't touch within the search distance, Grbl stops with an alarm, and the run stops with it:

![A run stopped by ALARM:5](images/probe-failed.png)

- **Nothing after the failed step ran.** In particular, no zero was set from a missing touch.
- Check the offsets before you go on, then **Unlock** (or **Home**) in the header.
- Then start again from a better place: closer to the surface, or with a longer search distance.

The tablet also refuses to start when something isn't right, and says why under the steps:

- the machine isn't idle, or is in alarm;
- the spindle runs (if the probe asks for that);
- the probe input is already on: something touches the probe, or the wiring is wrong;
- the connection test hasn't been done (if the probe asks for it).

## Inches

On a machine in G20, sizes, feeds and results show in inches, on the Probe tab and in Settings > Probes. The probes are stored in millimeters, so switching units changes nothing about them.

---

Previous: [MDI and macros](mdi-and-macros.md) · Next: [Settings](settings.md) · [Contents](README.md)
