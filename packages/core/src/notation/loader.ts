import type { Metamodel } from '@core/model/metamodel';
import { metamodelOf } from '@core/model/packages';
import type { SchemaModel } from '@core/notation/moddlePackage';
import { buildManifest, sortSchemas, type SchemaInfo } from '@core/notation/manifest';
import { readPlugins, type PluginFailure, type PluginManifest } from '@core/notation/plugin';

/** Every plugin is a folder with a `SKILL.md`; its front matter says what the plugin contributes. */
const manifestSources = import.meta.glob('@plugins/*/SKILL.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Every YAML under the plugins but their examples, by path; a plugin's `schema` picks its own out of these. */
const yamlSources = import.meta.glob(['@plugins/*/**/*.yaml', '!**/examples/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** The shipped plugins, read once from what Vite bundled (`readPlugins`, which a spec gives the same files from disk). */
const shipped = readPlugins(
  Object.fromEntries(Object.entries(manifestSources).map(([path, source]) => [path.split('/').at(-2) ?? path, source])),
  (folder, file) => yamlSources[Object.keys(yamlSources).find((path) => path.endsWith(`/${folder}/${file}`)) ?? ''],
);
for (const { sourceName, message } of shipped.failures) console.error(`[studyflow plugin] ${sourceName} was not loaded: ${message}`);

/** What of the shipped plugins did not read, which Settings and `studyflow validate` say. */
export const SCHEMA_LOAD_FAILURES: readonly PluginFailure[] = shipped.failures;

export const PLUGINS: PluginManifest[] = shipped.plugins.map((plugin) => plugin.manifest);

export const SCHEMA_MODELS: SchemaModel[] = sortSchemas(shipped.plugins.flatMap((plugin) => plugin.schemas));

export const SCHEMAS: SchemaInfo[] = buildManifest(SCHEMA_MODELS);

export const SCHEMA_NAMES: string[] = SCHEMAS.map((schema) => schema.prefix);

/** The schemas the shipped plugin `name` brings, in load order: none for a plugin that brings none. */
export function schemasOfPlugin(name: string): SchemaModel[] {
  return sortSchemas(shipped.plugins.find((plugin) => plugin.manifest.name === name)?.schemas ?? []);
}

/** The metamodel of the shipped schemas `prefixes` names (the required ones always), with `installed`, the schemas of
 * plugins installed beside the app (`studyflow plugin add`), which load whenever given. `shipped` is the shipped
 * schemas as they are read: the packaged ones, or the same schemas fetched from elsewhere (the modeler's
 * `schemaSources.ts`). What compiling them found wrong is warned of here, and kept on the metamodel's catalog
 * (`diagnostics`). */
export function loadSchemas(prefixes: string[], installed: SchemaModel[] = [], shipped: readonly SchemaModel[] = SCHEMA_MODELS): Metamodel {
  const enabled = new Set(prefixes);
  for (const schema of SCHEMAS) if (schema.required) enabled.add(schema.prefix);

  const own = new Set(shipped.map((model) => model.prefix));
  const models = sortSchemas([
    ...shipped.filter((model) => enabled.has(model.prefix)),
    ...installed.filter((model) => !own.has(model.prefix)),
  ]);

  const metamodel = metamodelOf(models);

  for (const diagnostic of metamodel.catalog.diagnostics) {
    console.warn(`[studyflow schema] ${diagnostic}`);
  }

  return metamodel;
}

/** The metamodel of every shipped schema, with `installed`. */
export function loadAllSchemas(installed: SchemaModel[] = []): Metamodel {
  return loadSchemas(SCHEMA_NAMES, installed);
}
