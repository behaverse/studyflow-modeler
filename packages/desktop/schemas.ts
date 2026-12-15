import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { LOCAL_SCHEMAS } from '@core/served';

import type { Served } from './serve';

/* `--schemas <folder>`: a copy of the schemas repository's `studyflow` folder, read afresh per request, which the
 * modeler reads when its Settings put Local first. */

export function serveSchemas(folder: string | undefined, files: Record<string, Served>): void {
  if (!folder || !existsSync(folder)) return;
  const schemas = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.moddle.yaml')) : []);
  for (const name of schemas(folder)) files[`/${LOCAL_SCHEMAS}${name}`] = path.join(folder, name);
  for (const name of schemas(path.join(folder, 'plugins'))) files[`/${LOCAL_SCHEMAS}plugins/${name}`] = path.join(folder, 'plugins', name);
}
