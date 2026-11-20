import { spawn } from 'node:child_process';
import path from 'node:path';

// The Chromiums looked for, best first, which a runner's own Chromium reads too (the SDK's chromium.py).
import CHROMIUMS from '../runtime-local/python/chromium.json';

/* The desktop app's window: what `studyflow ui` opens the modeler in, and `npm run dev:desktop` the dev server. */

/** A Chromium on this machine (on `platform`, where `exists` finds a file; on Linux, in one of `dirs`, the PATH's), if
 * any: the app runs in its `--app` mode (a window of its own, no tabs or address bar), and Chromium is the one engine
 * with the File System Access API that saving back to disk needs. */
export function chromium(platform: NodeJS.Platform, exists: (file: string) => boolean, dirs: string[]): string | undefined {
  if (platform === 'darwin') {
    return CHROMIUMS.darwin
      .map((app) => `/Applications/${app}.app/Contents/MacOS/${app}`)
      .find(exists);
  }
  if (platform === 'linux') {
    return CHROMIUMS.linux
      .flatMap((name) => dirs.map((dir) => path.join(dir, name)))
      .find(exists);
  }
  return undefined;
}

/** What a window is opened with, which the caller reads off its machine. */
export type WindowOptions = {
  /** The Chromium to open it in ({@link chromium}), when the machine has one. */
  app: string | undefined;
  /** The profile that Chromium keeps for the app. */
  profile: string;
  platform: NodeJS.Platform;
  /** The environment the default browser's opener is found and started in. */
  env: NodeJS.ProcessEnv;
};

/** Open `url` as a window of its own in `app`, a Chromium, else in the default browser. The window is the app's
 * lifetime: resolves when it closes (never, in the browser case). Also what `npm run dev:desktop` opens. */
export function openWindow(url: string, { app, profile, platform, env }: WindowOptions): Promise<void> {
  if (!app) {
    const [command, args] = platform === 'darwin' ? ['open', [url]]
      : platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
    spawn(command, args, { stdio: 'ignore', detached: true, env }).on('error', () => {}).unref();
    return new Promise(() => {});
  }
  // Its own profile: the app's file grants and drafts, apart from the user's browsing; also its own process, so
  // closing the window ends this one.
  // ponytail: one profile; a second `ui --port N` hands its window to the running Chromium and returns at once.
  const child = spawn(app, [
    `--app=${url}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
  ], { stdio: 'ignore' });
  return new Promise((resolve) => child.on('exit', () => resolve()).on('error', () => resolve()));
}
