# Getting started

This page takes you from nothing to a connected machine in about ten minutes.

## What you need

- **cncjs 1.14.2 or later**, running on the computer the machine is plugged into (often a Raspberry Pi).
- **A controller cncjs supports.** Grbl 1.1 is what the tablet is tested with most.
- **A phone or tablet** with a current browser: Chrome, Edge, Firefox or Safari. A desktop browser works too.
- The phone or tablet and the cncjs computer **on the same network**.

## Install

Everything here happens on the cncjs computer.

**1. Install the package** with the same Node.js and npm that cncjs uses:

```bash
npm install -g cncjs-shopfloor-tablet
```

If global installs need root on your system, put `sudo` in front.

> **During the beta**, version 3 is published under the `next` tag: `npm install -g cncjs-shopfloor-tablet@next`. Without the tag you get version 2.

**2. Ask it where it went:**

```bash
cncjs-shopfloor-tablet          # prints the folder with the UI files
cncjs-shopfloor-tablet --cncrc  # prints a ready-made .cncrc entry
```

**3. Tell cncjs about it.** Open `.cncrc` in the home folder of the user that runs cncjs, and add a mount point. If you already have a `mountPoints` list, add the entry to it.

```json
{
  "watchDirectory": "/home/pi/gcode",
  "mountPoints": [
    { "route": "/tablet", "target": "/usr/lib/node_modules/cncjs-shopfloor-tablet/src/" }
  ]
}
```

Use the folder that step 2 printed as `target`.

`watchDirectory` is the folder with your G-code files. The Files tab shows it. Without it, the Files tab has nothing to show.

**4. Restart cncjs.**

## Open it

On the phone or tablet, open:

```
http://<cncjs computer>:8000/tablet/
```

For example `http://cnc-pi:8000/tablet/` or `http://192.168.1.20:8000/tablet/`.

> **User accounts:** if cncjs asks you to sign in, sign in to the full cncjs interface first, in the same browser. The tablet uses that session.

> **Another address:** the mount point can be deeper than `/tablet` (e.g. `/ui/tablet`), and cncjs can sit behind a reverse proxy under a prefix (e.g. `https://shop.example/cnc/tablet/`). The tablet finds cncjs by itself. If it doesn't, see [Troubleshooting](troubleshooting.md#connecting).

## Connect

The first time, the tablet shows the connect screen.

![The connect screen](images/connect.png)

1. **Pick the port** your machine is on. Ports you named in `.cncrc` show with their name (here *AnoleX 3030 Pro*). A port another device already opened says *in use*: you can still pick it, and share the connection.
2. **Pick the controller** and the **baud rate**, as in cncjs.
3. Leave **Connect automatically** on, so the tablet opens this port by itself next time.
4. Tap **Connect**.

You land on the **Machine** tab (on a phone: **Jog**). That's it.

> **Several devices on one machine** is normal: the full cncjs interface, a phone and a tablet can all be connected at once. Each sees what the others do.

## Install it as an app (optional)

Installed, the tablet opens full screen from the home screen, like any app, and shows an offline page when cncjs is switched off.

Browsers install a page as an app **only over HTTPS**. A plain `http://…:8000` address works in the browser, but has no install option.

The usual way is a small web server with HTTPS in front of cncjs, such as [Caddy](https://caddyserver.com):

1. Install Caddy on the cncjs computer.
2. Give it a site that passes everything on to cncjs, in `/etc/caddy/Caddyfile`:

   ```
   cnc-pi.local {
       reverse_proxy localhost:8000
   }
   ```

3. Restart Caddy, then open `https://cnc-pi.local/tablet/` on the tablet.
4. For a name that isn't on the public internet, Caddy makes its own certificate. Install Caddy's root certificate on the tablet once, so the browser trusts it. (For Caddy's Debian package it is in `/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt`.)
5. In the browser menu, choose **Install app** or **Add to Home screen**. Settings > App > Install says the same.

> **Just trying it on one tablet?** In Chrome or Edge, open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add your `http://…:8000` address, and restart the browser. That's fine for a test, not for every day.

## Updating

```bash
npm install -g cncjs-shopfloor-tablet
```

Then reload the page. The mount point stays the same, and so do your settings.

---

Next: [The screen](the-screen.md) · [Contents](README.md)
