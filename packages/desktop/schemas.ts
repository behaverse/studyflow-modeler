import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { LOCAL_SCHEMAS } from '@core/served';

import type { Served } from './serve';

/* `studyflow ui --schemas <folder>`: a folder laid out as the schemas repository's `studyflow` folder (the core at its
 * root, every other schema in `plugins/`), served beside the app at `LOCAL_SCHEMAS`, each file read afresh per request,
 * so an edit there reaches the next load. The modeler reads it when its Settings put the local source first. */

/** Serve the schemas of `folder` into `files`; nothing when there is no such folder. */
export function serveSchemas(folder: string | undefined, files: Record<string, Served>): void {
  if (!folder || !existsSync(folder)) return;
  const schemas = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.moddle.yaml')) : []);
  for (const name of schemas(folder)) files[`/${LOCAL_SCHEMAS}${name}`] = path.join(folder, name);
  for (const name of schemas(path.join(folder, 'plugins'))) files[`/${LOCAL_SCHEMAS}plugins/${name}`] = path.join(folder, 'plugins', name);
}
