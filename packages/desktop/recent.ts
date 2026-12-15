import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { MAX_RECENT, RECENT_FILES_LIST, type ServedRecent } from '@core/served';

import type { Served } from './serve';

/* The files `studyflow ui` opened lately, newest first, which the New Study dialog lists under Recent. */

export type RecentFile = { path: string; openedAt: number };

const LIST = `/${RECENT_FILES_LIST}`;

/** Those still on disk; a list that does not read is none. */
export function recentFiles(store: string): RecentFile[] {
  try {
    const kept = JSON.parse(readFileSync(store, 'utf8')) as RecentFile[];
    return kept.filter((file) => typeof file?.path === 'string' && existsSync(file.path));
  } catch {
    return [];
  }
}

/** A store that cannot be written keeps no list; the file still opens. */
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

/** A file keeps its served path for the whole launch, however the list changes. `reopened` is `serveUi`'s `opened`. */
export function serveRecent(store: string, files: Record<string, Served>, clock: () => number, opened?: string): { url?: string; reopened: (file: string) => void } {
  const recent = opened ? rememberRecentFile(store, opened, clock()) : recentFiles(store);
  const urls = new Map(recent.map((file, index) => [file.path, `/recent/${index}/${encodeURIComponent(path.basename(file.path))}`]));
  const list = (): void => {
    const listed: ServedRecent[] = recentFiles(store).flatMap(({ path: file, openedAt }) => {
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
