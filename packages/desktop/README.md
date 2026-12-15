# @behaverse/studyflow-desktop

The desktop app: `studyflow ui [file]` serves the webapp's `dist/` from this machine and opens it in a Chromium app window (Chrome, Chromium, Brave, or Edge; the default browser without one).
The command ends when the window closes.

It serves the schemas of the plugins installed beside the CLI (`studyflow plugin add`) as `installed-plugins.json`, which the modeler loads with its own, locked on in Settings.

It keeps the files it opened in `$STUDYFLOW_HOME/recent.json` (`recent.ts`).
Each is served again at a path of its own, which the page reads, writes with a PUT, and POSTs when it opens the file again.
Their list is `/recent.json`, which the New Study dialog shows under Recent and a DELETE from the page forgets.

```bash
npm run build                                   # dist/, which the desktop app serves
node packages/cli/dist/studyflow.mjs ui         # as installed: `studyflow ui`
npm run dev:desktop                             # the dev server, opened the same way
```
