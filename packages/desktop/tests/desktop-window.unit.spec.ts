import { test, expect } from '@playwright/test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { chromium, openWindow } from '../window';

/** The window `studyflow ui` opens the modeler in: a Chromium's app window, else the default browser. A stand-in
 * for each program it starts writes down what it was given, so no browser opens. */

const PAGE = 'http://127.0.0.1:4174/app';

/** A program at `file` that writes its arguments, a line each, to `<file>.args`, and exits. */
function standIn(file: string): string {
  writeFileSync(file, '#!/bin/sh\nprintf \'%s\\n\' "$@" > "$0.args"\n');
  chmodSync(file, 0o755);
  return file;
}

const argsOf = (file: string): string => (existsSync(`${file}.args`) ? readFileSync(`${file}.args`, 'utf8') : '');

test('a Chromium is looked for where each system keeps one, the best first; elsewhere there is none', () => {
  const mac = (app: string) => `/Applications/${app}.app/Contents/MacOS/${app}`;
  const only = (...files: string[]) => (file: string) => files.includes(file);
  expect(chromium('darwin', () => true, [])).toBe(mac('Google Chrome'));
  expect(chromium('darwin', only(mac('Microsoft Edge'), mac('Brave Browser')), [])).toBe(mac('Brave Browser'));
  expect(chromium('darwin', () => false, [])).toBeUndefined();
  // Linux's is in one of the PATH's folders, which the caller names.
  const dirs = ['/opt/first', '/usr/bin'];
  expect(chromium('linux', only('/usr/bin/chromium', '/usr/bin/google-chrome'), dirs)).toBe('/usr/bin/google-chrome');
  expect(chromium('linux', () => false, dirs)).toBeUndefined();
  expect(chromium('win32', () => true, dirs)).toBeUndefined();
});

test('the window is the Chromium in its app mode, on a profile of its own, and closing it ends the wait', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'studyflow-window-'));
  const app = standIn(path.join(dir, 'chromium'));
  const profile = path.join(dir, 'profile');
  const machine = { profile, platform: process.platform, env: process.env };
  await openWindow(PAGE, { ...machine, app });
  expect(argsOf(app).split('\n')).toEqual([
    `--app=${PAGE}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '',
  ]);
  // One that does not start ends it too, rather than leave the edit waiting.
  await openWindow(PAGE, { ...machine, app: path.join(dir, 'missing') });
});

test('with no Chromium the default browser opens the page, and nothing waits for it to close', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'studyflow-window-'));
  const opener = standIn(path.join(dir, process.platform === 'darwin' ? 'open' : 'xdg-open'));
  // The opener is found on the PATH of the environment the window is given: this one, the stand-in's alone.
  const opened = openWindow(PAGE, { app: undefined, profile: path.join(dir, 'profile'), platform: process.platform, env: { PATH: dir } });
  await expect.poll(() => argsOf(opener)).toBe(`${PAGE}\n`);
  const settled = await Promise.race([opened.then(() => true), new Promise((resolve) => setTimeout(resolve, 100, false))]);
  expect(settled, 'a tab in a browser says nothing when it closes').toBe(false);
});
