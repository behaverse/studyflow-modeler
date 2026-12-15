import * as yaml from 'js-yaml';

import { fromModdleYaml, type SchemaModel } from '@core/notation/moddlePackage';

/** `SKILL.md`'s front matter, per the Agent Skills specification (https://agentskills.io/specification). What a plugin
 * contributes is under `metadata`, as strings; nothing is found by file name. */
export type PluginManifest = {
  /** The folder's name, and the runner's (`--runner reachy=…`, `STUDYFLOW_REACHY_PY`). */
  name: string;
  description: string;
  /** `schema`: its `*.moddle.yaml` files, comma-separated, relative to its folder. */
  schemas: string[];
  /** `runtimes.<runtime>`: for `local` a command run in the plugin's folder (the partial-runner contract), for `browser`
   * a module the browser runtime imports. */
  runtimes?: Record<string, string>;
  /** `modeler`: the module the modeler imports (`modeler.ts`). */
  modelerModule?: string;
  /** `schemes`: the `<scheme>://` references its runners execute, so an unclaimed one is reported before a run. */
  schemes?: string[];
};

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
/** The specification's `name`: 1-64 lowercase alphanumerics and single hyphens, not at either end. */
const NAME = /^(?!-)(?!.*--)[a-z0-9-]{1,64}(?<!-)$/;

/** The specification wants `name` to match `folder`; the browser runtime, rooted in a plugin folder, passes none. */
export function parsePluginManifest(markdown: string, folder?: string): PluginManifest {
  const match = markdown.match(FRONT_MATTER);
  if (!match) throw new Error(`SKILL.md in ${folder ?? '?'}/ has no YAML front matter`);
  const data = (yaml.load(match[1]) ?? {}) as Record<string, unknown>;
  const name = String(data.name ?? '');
  if (!NAME.test(name)) throw new Error(`SKILL.md in ${folder ?? name}/: name "${name}" is not lowercase alphanumerics and hyphens`);
  if (folder !== undefined && name !== folder) throw new Error(`SKILL.md in ${folder}/ names itself "${name}"; the folder is the name.`);
  const description = String(data.description ?? '').trim();
  if (!description || description.length > 1024) throw new Error(`SKILL.md in ${name}/: description is empty or over 1024 characters`);

  const meta = (data.metadata ?? {}) as Record<string, unknown>;
  const byRuntime = (key: string): Record<string, string> | undefined => {
    const map = meta[key];
    if (!map || typeof map !== 'object') return undefined;
    return Object.fromEntries(Object.entries(map as Record<string, unknown>).map(([runtime, value]) => [runtime, String(value)]));
  };
  return {
    name,
    description,
    schemas: meta.schema === undefined ? [] : String(meta.schema).split(',').map((file) => file.trim()).filter(Boolean),
    runtimes: byRuntime('runtimes'),
    modelerModule: meta['modeler'] === undefined ? undefined : String(meta['modeler']),
    schemes: meta.schemes === undefined ? undefined : String(meta.schemes).split(',').map((scheme) => scheme.trim()).filter(Boolean),
  };
}

export type Plugin = { manifest: PluginManifest; schemas: SchemaModel[] };

export type PluginFailure = { sourceName: string; message: string };

/** The one way plugins are read: the apps' bundle, installed plugins, the specs' disk. What does not read is left out
 * as a failure, not thrown. */
export function readPlugins(manifests: Record<string, string>, schemaText: (folder: string, file: string) => string | undefined): { plugins: Plugin[]; failures: PluginFailure[] } {
  const plugins: Plugin[] = [];
  const failures: PluginFailure[] = [];
  const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
  for (const folder of Object.keys(manifests).sort((a, b) => a.localeCompare(b))) {
    let manifest: PluginManifest;
    try {
      manifest = parsePluginManifest(manifests[folder], folder);
    } catch (error) {
      failures.push({ sourceName: `${folder}/SKILL.md`, message: said(error) });
      continue;
    }
    const schemas: SchemaModel[] = [];
    for (const file of manifest.schemas) {
      const sourceName = `${manifest.name}/${file}`;
      const text = schemaText(folder, file);
      if (text === undefined) {
        failures.push({ sourceName, message: 'SKILL.md declares this schema, but there is no such file' });
        continue;
      }
      try {
        schemas.push(fromModdleYaml(text, sourceName));
      } catch (error) {
        failures.push({ sourceName, message: said(error) });
      }
    }
    plugins.push({ manifest, schemas });
  }
  return { plugins, failures };
}
