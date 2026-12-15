import { existsSync } from 'node:fs';

import { INSTALLED_PLUGINS_LIST, type ServedSchema } from '@core/served';

import { serveRecent } from './recent';
import { serveSchemas } from './schemas';
import { serveUi, type Served } from './serve';
import { openWindow, type WindowOptions } from './window';

/* The page knows it is in a window of its own (`display-mode: standalone`) and styles itself as the system's:
 * assets/css/desktop.css. */

export type UiOptions = {
  /** The built modeler (`dist/`); none when it is not built. */
  root?: string;
  port?: number;
  host?: string;
  /** commander's `--no-open` sets this false. */
  open?: boolean;
  /** What `studyflow plugin add` installed, whose schemas the modeler loads beside its own. */
  installed?: ServedSchema[];
  /** A folder the modeler may read its schemas from (`schemas.ts`). */
  schemas?: string;
  /** Where the files opened lately are listed (`recent.ts`). */
  recent: string;
  /** In ms since the epoch. */
  clock: () => number;
  window: WindowOptions;
};

/** Serve the modeler and open it on `file`, if given, which leads the recent files and is fetched by `/app?open=`. */
export async function ui(file: string | undefined, options: UiOptions): Promise<void> {
  const { root } = options;
  if (!root) throw new Error('The desktop app is not built. From the repo: `npm run build` (writes dist/), then `studyflow ui` again.');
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
