/** The highest source in the Settings' order that has a schema wins; a folder holds the core at its root, the rest in `plugins/`. */
import { STUDYFLOW } from '@core/constants';
import { toPrefix } from '@core/naming';
import { fromModdleYaml, type SchemaModel } from '@core/notation/moddlePackage';
import { LOCAL_SCHEMAS } from '@core/served';

export type SchemaSourceId = 'local' | 'remote' | 'packaged';

/** Every source, in the order a new user has them. */
export const SCHEMA_SOURCES: readonly SchemaSourceId[] = ['local', 'remote', 'packaged'];

/** The schemas repository's `studyflow` folder; a release's set is under `versions/v<YY.M.N>/` (`npm run release:schemas`). */
export const DEFAULT_SCHEMAS_URL = 'https://github.com/behaverse/schemas/tree/main/studyflow/';

/** So a slow network never holds the boot. */
const TIMEOUT_MS = 8000;

/** `skipped`: not read here, as the local folder outside `studyflow ui`. */
export type SourceState = { state: 'read'; prefixes: string[] } | { state: 'failed'; reason: string } | { state: 'skipped' };

/** Every source once, those the Settings do not name at their default place. */
export function sourceOrder(order: readonly string[]): SchemaSourceId[] {
  const known = order.filter((id, index): id is SchemaSourceId => SCHEMA_SOURCES.includes(id as SchemaSourceId) && order.indexOf(id) === index);
  for (const id of SCHEMA_SOURCES) if (!known.includes(id)) known.splice(SCHEMA_SOURCES.indexOf(id), 0, id);
  return known;
}

/** A GitHub tree URL (the branch one segment) becomes its raw files' address; the trailing slash makes a path resolve inside it. */
export function schemasFolder(url: string): string {
  const given = new URL(url.trim() || DEFAULT_SCHEMAS_URL);
  const [owner, repo, tree, branch, ...path] = given.pathname.split('/').filter(Boolean);
  const folder = given.hostname === 'github.com' && tree === 'tree' && branch
    ? `https://raw.githubusercontent.com/${owner}/${repo}/${[branch, ...path].join('/')}`
    : given.href;
  return folder.endsWith('/') ? folder : `${folder}/`;
}

export function schemaPath(prefix: string): string {
  return prefix === toPrefix(STUDYFLOW.Study) ? `${prefix}.moddle.yaml` : `plugins/${prefix}.moddle.yaml`;
}

/** A file counts only if it declares its packaged schema's prefix and namespace; throws when the folder gives none. */
export async function readFolder(packaged: readonly SchemaModel[], folder: string, fetchFile: typeof fetch = fetch): Promise<Map<string, SchemaModel>> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const read = async (own: SchemaModel) => {
    const url = new URL(schemaPath(own.prefix), folder).href;
    const response = await fetchFile(url, { cache: 'no-cache', signal });
    if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`.trim());
    // A server that answers every path with its page serves no schema there.
    if (response.headers.get('content-type')?.includes('text/html')) throw new Error(`${url}: not served`);
    const model = fromModdleYaml(await response.text(), url);
    if (model.prefix !== own.prefix) throw new Error(`${url} declares the prefix ${model.prefix}, not ${own.prefix}`);
    if (model.uri !== own.uri) throw new Error(`${url} declares the namespace ${model.uri}, not ${own.uri}`);
    return model;
  };
  const results = await Promise.allSettled(packaged.map(read));
  const found = new Map<string, SchemaModel>();
  results.forEach((result, index) => { if (result.status === 'fulfilled') found.set(packaged[index].prefix, result.value); });
  if (found.size === 0) {
    const failure = results.find((result) => result.status === 'rejected');
    throw failure?.reason instanceof Error ? failure.reason : new Error(`${folder}: no schema`);
  }
  return found;
}

/** The local folder sits beside `page` and is read only when `local` (`studyflow ui` serves the page). */
export async function readSources(
  packaged: readonly SchemaModel[],
  { order, url, page, local }: { order: readonly SchemaSourceId[]; url: string; page: string; local: boolean },
  fetchFile: typeof fetch = fetch,
): Promise<{ models: readonly SchemaModel[]; from: Record<string, SchemaSourceId>; states: Record<SchemaSourceId, SourceState> }> {
  const states: Record<SchemaSourceId, SourceState> = {
    local: { state: 'skipped' },
    remote: { state: 'skipped' },
    packaged: { state: 'read', prefixes: packaged.map((model) => model.prefix) },
  };
  const found = new Map<SchemaSourceId, Map<string, SchemaModel>>([['packaged', new Map(packaged.map((model) => [model.prefix, model]))]]);
  await Promise.all(order.filter((id) => id === 'remote' || (id === 'local' && local)).map(async (id) => {
    try {
      const folder = id === 'local' ? new URL(LOCAL_SCHEMAS, page).href : schemasFolder(url);
      const models = await readFolder(packaged, folder, fetchFile);
      found.set(id, models);
      states[id] = { state: 'read', prefixes: [...models.keys()] };
    } catch (err) {
      states[id] = { state: 'failed', reason: err instanceof Error ? err.message : String(err) };
    }
  }));
  const from: Record<string, SchemaSourceId> = {};
  const models = packaged.map((own) => {
    const id = order.find((source) => found.get(source)?.has(own.prefix)) ?? 'packaged';
    from[own.prefix] = id;
    return found.get(id)?.get(own.prefix) ?? own;
  });
  return { models, from, states };
}
