# Settings

Settings are kept **on each device**: a phone and a tablet can have different colors, steps and languages. Probes are the exception: they live on the cncjs server (see [Probing](probing.md#set-up-a-probe)).

Open Settings from the tabs (on a phone: the icon at the top right). Changes apply at once; there's no Save.

## Appearance

![Settings: Appearance](images/settings-appearance.png)

- **Color mode**
  - **Follow cncjs:** the mode set in the full cncjs interface (Settings > General).
  - **Light** or **Dark**, on this device only.
  - **Auto:** this device's own light or dark setting.
- **Position colors:** a color for the work position and for the machine position, e.g. green digits like an old control. Dark and light mode keep their own colors. If a color is hard to read on the background, the tablet says so.

## Jogging

![Settings: Jogging](images/settings-jogging.png)

- **Steps in mm, Steps in inches, Steps in degrees:** the four step sizes on the Machine tab, separated by commas.
- **Jog feed:** for XY and for Z, and for rotary axes in degrees per minute.
- **Hold to jog** (Grbl): hold an arrow to move until you let go. See [Jogging](jogging.md#hold-to-jog-grbl).
- **Diagonal jog buttons:** four more buttons that move X and Y together.
- **Confirm zeroing and X0 Y0:** ask before a Zero button changes the work offset, and before moving to X0 Y0. On by default.

## MDI

![Settings: MDI](images/settings-mdi.png)

- **Confirm macros:** show the first lines of a macro and ask before it runs.
- **Message colors:** for your commands, the controller's answers, and `ok`. Errors and alarms are always red.
- **Recent commands shown:** how many recent commands show as buttons; 0 hides the row. **Clear history** forgets them.

## Probes

The probes, with **Edit** and **Add probe**. See [Set up a probe](probing.md#set-up-a-probe).

## Machine

![Settings: Machine](images/settings-machine.png)

- **Connection:** the port and controller you're connected to.
  - **Disconnect** disconnects only this device. The machine stays connected for the others.
  - **Close port** closes the port for every device, including the full cncjs interface and pendants.
- **Axes:** which axes the controller reports. Rotary axes you don't use can be hidden.
- **Connect automatically:** open the last port when the page loads.

## App

![Settings: App, Language](images/settings-language.png)

- **Language:** *Follow cncjs* uses the language of the full cncjs interface (then the browser's). Or pick one for this device. The page reloads to switch.
- **When cncjs is unreachable:** what to show when the cncjs server goes away (switched off, Wi-Fi gone):
  - **Like cncjs:** what `.cncrc` says (`connectionRecovery.offlineFallback`).
  - **Offline page:** after 30 seconds, a page that says cncjs is offline, and goes back to the app by itself once cncjs answers.
  - **Stay open:** keep the page, and keep reconnecting, however long it takes.
- **Install as app:** installs the tablet on the home screen, over HTTPS. See [Getting started](getting-started.md#install-it-as-an-app-optional).
- **Version:** the version you're running. Useful in a bug report.

![The offline page](images/offline-page.png)

## Languages

The tablet speaks the same languages as cncjs: English, German, French, Spanish, Italian, Portuguese (Portugal and Brazil), Dutch, Norwegian, Russian, Ukrainian, Czech, Hungarian, Turkish, Japanese, and Chinese (Simplified and Traditional).

Found a wrong word? Each language is one file in [`src/locales`](../src/locales). Corrections are welcome as an issue or a pull request.

---

Previous: [Probing](probing.md) · Next: [Troubleshooting](troubleshooting.md) · [Contents](README.md)
