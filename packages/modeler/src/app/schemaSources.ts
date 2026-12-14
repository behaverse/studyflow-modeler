/**
 * Where the shipped schemas are read from, in the order the Settings keep: `local`, the folder `studyflow ui` serves
 * beside the app (`LOCAL_SCHEMAS`); `remote`, the schemas repository; `packaged`, the ones built into the app. Every
 * source is read, and a schema is taken from the highest source that has it: one higher in the order overrides the
 * same schema lower down, and the packaged ones give whatever no source above them has. A folder holds Studyflow's
 * family as the schemas repository does: the core at its root (`studyflow.moddle.yaml`), every other schema in
 * `plugins/`, each named by its prefix, and may hold only some of them.
 */
import { STUDYFLOW } from '@core/constants';
import { toPrefix } from '@core/naming';
import { fromModdleYaml, type SchemaModel } from '@core/notation/moddlePackage';
import { LOCAL_SCHEMAS } from '@core/served';

export type SchemaSourceId = 'local' | 'remote' | 'packaged';

/** Every source, in the order a new user has them. */
export const SCHEMA_SOURCES: readonly SchemaSourceId[] = ['local', 'remote', 'packaged'];

/** The folder the remote source reads unless the Settings name another: the schemas repository's `studyflow` folder.
 * A published set is a folder of the same layout under it: `versions/v<YY.M.N>/` for a Studyflow release's
 * (`npm run release:schemas`), `versions/v<YY.MMDD>/` for one published before. */
export const DEFAULT_SCHEMAS_URL = 'https://github.com/behaverse/schemas/tree/main/studyflow/';

/** How long a source may take before it is given up, so a slow network never holds the boot. */
const TIMEOUT_MS = 8000;

/** What came of a source at boot: the schemas it has, by prefix; none, and why; or not read here (the local folder
 * outside `studyflow ui`). */
export type SourceState = { state: 'read'; prefixes: string[] } | { state: 'failed'; reason: string } | { state: 'skipped' };

/** `order` as the Settings may hold it, made whole: every source once, those it does not name at their default place. */
export function sourceOrder(order: readonly string[]): SchemaSourceId[] {
  const known = order.filter((id, index): id is SchemaSourceId => SCHEMA_SOURCES.includes(id as SchemaSourceId) && order.indexOf(id) === index);
  for (const id of SCHEMA_SOURCES) if (!known.includes(id)) known.splice(SCHEMA_SOURCES.indexOf(id), 0, id);
  return known;
}

/**
 * The address the remote source's files are read under, of the folder the Settings name, which holds the schemas
 * itself (`studyflow.moddle.yaml` and `plugins/`): a folder as GitHub shows it
 * (`https://github.com/o/r/tree/<branch>/<path>`, the branch one segment) is read from its raw files; any other
 * address is the folder as it is. Answers with a trailing slash, so a file's path resolves inside it.
 */
export function schemasFolder(url: string): string {
  const given = new URL(url.trim() || DEFAULT_SCHEMAS_URL);
  const [owner, repo, tree, branch, ...path] = given.pathname.split('/').filter(Boolean);
  const folder = given.hostname === 'github.com' && tree === 'tree' && branch
    ? `https://raw.githubusercontent.com/${owner}/${repo}/${[branch, ...path].join('/')}`
    : given.href;
  return folder.endsWith('/') ? folder : `${folder}/`;
}

/** Where a schema is in a folder of the family, by its prefix. */
export function schemaPath(prefix: string): string {
  return prefix === toPrefix(STUDYFLOW.Study) ? `${prefix}.moddle.yaml` : `plugins/${prefix}.moddle.yaml`;
}

/**
 * The `packaged` schemas `folder` has, by prefix: each file there that reads and declares the prefix and namespace of
 * the packaged schema it stands for. Throws, saying why, when the folder gives none of them.
 */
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

/**
 * The shipped schemas, each from the highest source in `order` that has it, with the source it came from and what came
 * of each source. `page` is the page's address, which the local folder is beside, read only where `studyflow ui`
 * serves the page (`local`); `url` is the remote source's address.
 */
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
