# Files and running a job

## The Files tab

The Files tab shows the cncjs **watch folder** (`watchDirectory` in `.cncrc`), with folders first.

![The Files tab](images/files-top.png)

- **Date / Name** sorts the list, newest first or by name.
- **Filter files** narrows it down as you type.
- **↻** reads the folder again. cncjs doesn't announce new files, so tap it after copying files to the folder from elsewhere.

### Folders

Tap a folder to open it. The path at the top shows where you are, e.g. `./jobs/2026/pcb`:

- **./** is the top of the watch folder.
- Each folder in the path can be tapped, to jump back up to it.
- The **‹** arrow goes up one level.

![Inside a folder, with a file selected](images/files-folder.png)

The tab remembers the folder you used last, on each device.

## Load a program

1. **Tap the file.** It opens, showing its size and date, and a **Load** button.
2. **Tap Load.** cncjs reads the program, and the tablet switches to the Machine tab (on a phone: Run).

A program can't be loaded while a job runs or is paused, because cncjs would stop the job.

## Upload from the phone or tablet

You can send files from the device to the **top** of the watch folder. cncjs can't write into subfolders, so inside one the button reads **Upload to top**.

1. Tap **Upload** and pick one or more files.
2. If some of them are already there, the tablet asks once:

   ![Replace files that are already there?](images/files-replace.png)

   - **Replace them** uploads everything and replaces the old files.
   - **Skip them** keeps the old files and uploads only the new ones.

3. The files go one after another. If one fails, the rest still go, and the message names the one that failed.

![After the upload](images/files-uploaded.png)

New files show in the list right away. (cncjs itself takes a few seconds to notice them; the tablet keeps checking until it does.)

## Before you start: the toolpath

With a program loaded, the toolpath card shows what it will do.

- **Blue** lines are cuts still to do, **green** ones are done.
- **Dashed** lines are rapid moves.
- The amber **cross** is the work origin (X0 Y0); the red **dot** is the tool.
- The dashed **box** is the machine's travel (Grbl).
- **Top / 3D** switches the view.

![The toolpath in 3D](images/toolpath-3d.png)

Below the picture is the size of the program, and on Grbl, whether it fits:

- *80.0 × 80.0 mm, Z −1.50 to 5.00 · **fits the machine***, or
- *X runs 20.0 mm past the +X travel*: the program would leave the machine's travel with the current zero. Check your zero before you start.

The fit check uses Grbl's travel (`$130` to `$132`) and assumes the machine has been homed.

## Run

1. **Check** the zero, the tool, the clamps.
2. **Tap Start.** Jogging, zeroing, MDI and the other controls lock until the job is over.
3. **Watch** the progress: line, elapsed time and time left, e.g. *Line 455 of 2,007 · 0:04 · ≈ 0:12 left*.

![A job running, with the G-code listing](images/job-running.png)

The screen stays on while a job runs or is paused (this needs HTTPS, see [installing as an app](getting-started.md#install-it-as-an-app-optional)).

### The G-code listing

Switch the card from **Toolpath** to **G-code** to follow the program line by line.

| Mark | Color | Line |
|---|---|---|
| ✓ | green | done: the controller answered *ok* |
| ▸ | blue, highlighted | running now: the first line sent and not answered yet |
| · | blue | sent, waiting in the controller's buffer |
| | normal text | still to come |
| ✕ | red | failed, with the error next to it |

"Done" means the controller accepted the line into its buffer. The machine may still be working on it: Grbl plans a few lines ahead.

The listing follows the job by itself. Scroll away to look around; **Follow** brings you back to the running line.

### Pause, resume, stop

- **Pause** stops the motion smoothly (a feed hold). The spindle keeps turning.
- **Resume** continues where it stopped.
- **Stop** ends the job: the machine holds, then the controller resets.

![A paused job](images/job-paused.png)

### Tool changes (M6)

At an **M6**, the job pauses and says so, with the tool number from the program:

![The job paused at a tool change](images/job-m6.png)

1. Change the tool.
2. Measure its length, or set Z again (e.g. with the [probe](probing.md#z-surface)). Jogging is locked during a paused job, so do it with care, or stop the job.
3. Tap **Resume**. The tablet asks once more whether the new tool is in place and measured.

### When a line fails

If the controller refuses a line, the job pauses. The listing shows the line in red with the error:

![A job paused by an error](images/job-error.png)

Check what went wrong before you resume: the tablet asks before it continues. Often it's better to stop, fix the program, and start again.

## Overrides

The sliders change the **feed** and the **spindle speed** while a job runs, from 10 % to 200 %. **Rapid** has 25 %, 50 % and 100 %.

- The sliders only move when you **drag the knob**: brushing the track does nothing.
- The new value goes out when you let go.
- **Tap the number** to go back to 100 %.

---

Previous: [Jogging and zeroing](jogging.md) · Next: [Spindle and coolant](spindle-and-coolant.md) · [Contents](README.md)
