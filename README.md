# cncjs-shopfloor-tablet

A simple, touch-friendly UI for [cncjs](https://github.com/cncjs/cncjs) on phones and tablets, for setting up and running jobs on the shop floor.

> **Version 3 is under development on this branch.** It is a rebuild with phone and tablet layouts, light and dark color modes, and support for installing it as an app. It is not ready for use yet.
>
> The current release is **v2.0.1**: see the [`v2` branch](https://github.com/cncjs/cncjs-shopfloor-tablet/tree/v2) and the [releases](https://github.com/cncjs/cncjs-shopfloor-tablet/releases).

## Developing v3

v3 has no build step. The browser loads the files in `src/` as they are, so cncjs can serve a working copy directly.

1. Clone the repository and check out the `next` branch.
2. In your `~/.cncrc`, add a mount point for the working copy:

   ```json
   {
     "mountPoints": [
       { "route": "/tablet", "target": "/path/to/cncjs-shopfloor-tablet/src/" }
     ]
   }
   ```

3. Restart cncjs and open `http://<host>:8000/tablet/`. After changing a file, reload the page.

Run the unit tests with Node.js 18 or later (no `npm install` needed, there are no dependencies):

```bash
npm test
```

To run a single test file: `node --test test/connection.test.js`.

## Credits

cncjs-shopfloor-tablet was created by cheton; versions 1 and 2 were written mostly by Mitch Bradley. See the [contributors](https://github.com/cncjs/cncjs-shopfloor-tablet/graphs/contributors) for everyone who helped.

Version 3 reuses ideas and code from his [WebUI-tablet-extension](https://github.com/MitchBradley/WebUI-tablet-extension) for FluidNC, and layout ideas from [cncjs-raspi-tablet](https://github.com/chrisrossx/cncjs-raspi-tablet) by chrisrossx.

## License

MIT
