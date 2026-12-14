import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { INSTALLED_PLUGINS_LIST, type ServedSchema } from '@core/served';

import { serveRecent } from './recent';
import { serveSchemas } from './schemas';
import { serveUi, type Served } from './serve';
import { openWindow, type WindowOptions } from './window';

/* `studyflow ui [file]`: the desktop app. Serve the modeler (`npm run build`,
 * the same `dist/` the webapp is) from this machine and open it in a window of its own. The page knows it is in one
 * (`display-mode: standalone`) and styles itself as a window of the system's: assets/css/desktop.css. */

export type UiOptions = {
  port?: number;
  host?: string;
  /** commander's `--no-open` sets this false. */
  open?: boolean;
  /** The plugins installed beside the CLI (`studyflow plugin add`), whose schemas the modeler loads beside its own. */
  installed?: ServedSchema[];
  /** A folder of schemas the modeler may read its own from (`schemas.ts`); none is served when it does not exist. */
  schemas?: string;
  /** The file that keeps the list of the files opened lately (`recent.ts`). */
  recent: string;
  /** The time, in ms since the epoch: when a file was opened. */
  clock: () => number;
  /** What the app's window is opened with. */
  window: WindowOptions;
};

/** Where the desktop app can be, best first: the repo's `dist/` when this is the bundle in a checkout,
 * Homebrew's `libexec/ui` next to `bin/studyflow`, then beside the binary (the release tarball as unpacked). */
function uiDirCandidates(): string[] {
  const candidates: string[] = [];
  if (import.meta.url.startsWith('file:')) {
    candidates.push(fileURLToPath(new URL('../../../dist', import.meta.url)));
  }
  try {
    const binDir = path.dirname(realpathSync(process.execPath));
    candidates.push(path.join(binDir, '..', 'libexec', 'ui'), path.join(binDir, 'ui'));
  } catch { /* execPath is unreadable on some sandboxes; the other candidates still stand */ }
  return candidates;
}

export function uiDir(): string {
  const found = uiDirCandidates().find((dir) => existsSync(path.join(dir, 'app.html')));
  if (found) return found;
  throw new Error('The desktop app is not built. From the repo: `npm run build` (writes dist/), then `studyflow ui` again.');
}

/** Serve the modeler and open it, on `file` when given: the first of the recent files (`recent.ts`), each served at
 * a path of its own, which `/app?open=` fetches. */
export async function ui(file: string | undefined, options: UiOptions): Promise<void> {
  const root = uiDir();
  if (file && !existsSync(file)) throw new Error(`No such file: ${file}`);
  const files: Record<string, Served> = {};
  const recent = serveRecent(options.recent, files, options.clock, file);
  files[`/${INSTALLED_PLUGINS_LIST}`] = { text: JSON.stringify(options.installed ?? []), type: 'application/json' };
  serveSchemas(options.schemas, files);
  const host = options.host ?? '127.0.0.1';
  const server = await serveUi(root, host, options.port ?? 4174, files, recent.reopened);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : options.port;
  const url = `http://${host.includes(':') ? `[${host}]` : host}:${port}/app${recent.url ? `?open=${encodeURIComponent(recent.url)}` : ''}`;
  console.log(`Desktop app at ${url} (serving ${root}; Ctrl-C to stop)`);
  if (options.open === false) return;  // the listening server keeps the process alive; Ctrl-C ends it
  await openWindow(url, options.window);
  server.close();
  server.closeAllConnections();
}
