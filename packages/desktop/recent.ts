import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { RECENT_FILES_LIST } from '@core/served';

import type { Served } from './serve';

/* The files `studyflow ui` opened lately, newest first, kept in `store`, a file the caller names
 * (`$STUDYFLOW_HOME/recent.json`, `~/.studyflow`). The desktop app serves each again at a path of its own and lists them
 * at `/recent.json`, which the modeler's New dialog shows under Recent. Apart from `ui.ts` for the tests, as `serve.ts`
 * is. */

export type RecentFile = { path: string; openedAt: number };

/** As many as the New dialog lists. */
const MAX_RECENT = 5;
/** Where the page reads the list. */
const LIST = `/${RECENT_FILES_LIST}`;

/** The recent files that are still there. A list that does not read is no files. */
export function recentFiles(store: string): RecentFile[] {
  try {
    const kept = JSON.parse(readFileSync(store, 'utf8')) as RecentFile[];
    return kept.filter((file) => typeof file?.path === 'string' && existsSync(file.path));
  } catch {
    return [];
  }
}

/** Puts `file`, opened at `now`, first among the recent ones. A store that cannot be written keeps no list, and the file
 * still opens. */
export function rememberRecentFile(store: string, file: string, now: number): RecentFile[] {
  const opened = path.resolve(file);
  const files = [{ path: opened, openedAt: now }, ...recentFiles(store).filter((other) => other.path !== opened)].slice(0, MAX_RECENT);
  try {
    mkdirSync(path.dirname(store), { recursive: true });
    writeFileSync(store, `${JSON.stringify(files, null, 2)}\n`);
  } catch { /* kept for this launch alone */ }
  return files;
}

export function forgetRecentFiles(store: string): void {
  rmSync(store, { force: true });
}

/**
 * Serves the recent files `store` keeps for one launch, `opened` (the file the launch opens) first among them: `files`
 * gains a path per file, the page's to read and write, and their list (`url`, `name`, `openedAt` each), which a DELETE
 * from the page forgets. Returns the path `opened` is served at, and what the server does when the page says it opened
 * a file again (`serveUi`'s `opened`). A path stays its file's for the whole launch, however the list changes. `clock`
 * says when a file was opened, in ms since the epoch.
 */
export function serveRecent(store: string, files: Record<string, Served>, clock: () => number, opened?: string): { url?: string; reopened: (file: string) => void } {
  const recent = opened ? rememberRecentFile(store, opened, clock()) : recentFiles(store);
  const urls = new Map(recent.map((file, index) => [file.path, `/recent/${index}/${encodeURIComponent(path.basename(file.path))}`]));
  const list = (): void => {
    const listed = recentFiles(store).flatMap(({ path: file, openedAt }) => {
      const url = urls.get(file);
      return url ? [{ url, name: path.basename(file), openedAt }] : [];
    });
    files[LIST] = { type: 'application/json', text: JSON.stringify(listed), forget: () => { forgetRecentFiles(store); list(); } };
  };
  for (const [file, url] of urls) files[url] = file;
  list();
  return {
    url: opened && urls.get(path.resolve(opened)),
    reopened: (file) => { rememberRecentFile(store, file, clock()); list(); },
  };
}
