import { spawn } from 'node:child_process';
import path from 'node:path';

// Best first; the SDK's chromium.py reads the same list.
import CHROMIUMS from '../runtime-local/python/chromium.json';

/** Only Chromium has the File System Access API that saving to disk needs; `--app` gives a window without tabs. */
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

export type WindowOptions = {
  /** From {@link chromium}; without one, the default browser opens the page. */
  app: string | undefined;
  profile: string;
  platform: NodeJS.Platform;
  /** Where the default browser's opener is found. */
  env: NodeJS.ProcessEnv;
};

/** Resolves when the window closes, which ends the app; never when the default browser opened the page. */
export function openWindow(url: string, { app, profile, platform, env }: WindowOptions): Promise<void> {
  if (!app) {
    const [command, args] = platform === 'darwin' ? ['open', [url]]
      : platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
    spawn(command, args, { stdio: 'ignore', detached: true, env }).on('error', () => {}).unref();
    return new Promise(() => {});
  }
  // A profile of its own keeps file grants and drafts apart from the user's browsing, and gives a process of its own,
  // whose exit is the window's close.
  // ponytail: one profile; a second `ui --port N` hands its window to the running Chromium and returns at once.
  const child = spawn(app, [
    `--app=${url}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
  ], { stdio: 'ignore' });
  return new Promise((resolve) => child.on('exit', () => resolve()).on('error', () => resolve()));
}
