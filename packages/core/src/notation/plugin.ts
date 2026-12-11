import * as yaml from 'js-yaml';

import { fromModdleYaml, type SchemaModel } from '@core/notation/moddlePackage';

/** A plugin's manifest, read from the YAML front matter of its `SKILL.md`. The file follows the Agent
 * Skills specification (https://agentskills.io/specification): `name`, `description`, and optional
 * `license`, `compatibility` (the runtime environment a runner needs), `metadata`, `allowed-tools`. What
 * the plugin contributes to studyflow is declared under `metadata`, whose values are strings; nothing is
 * found by file name. What can be inferred is not declared: `examples/` is always the examples folder,
 * and a plugin is listed by its name. Whether it is required is its schema's to say (`required: true`). */
export type PluginManifest = {
  /** The folder's name, and the runner's (`--runner reachy=…`, `STUDYFLOW_REACHY_PY`). */
  name: string;
  description: string;
  /** `schema`: the BPMN extensions the plugin contributes (`*.moddle.yaml` files, comma-separated), relative to its
   * folder; each has a prefix of its own. */
  schemas: string[];
  /** `runtimes.<runtime>`: what the plugin gives each runtime (the names the study's `runtime` attribute uses) to
   * execute its elements, in any language. For `local` a command run in the plugin's folder following the
   * partial-runner contract; for `browser` a module the browser runtime imports. */
  runtimes?: Record<string, string>;
  /** `modeler`: a module the modeler imports (`modeler.ts`), exporting the projections it writes and the foreign formats it opens. */
  modelerModule?: string;
  /** `schemes`: the `<scheme>://` references its runners execute (`python`; `ollama, claude`), so a reference no
   * loaded plugin runs is reported before a run rather than found at the step. */
  schemes?: string[];
};

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
/** The specification's `name`: 1-64 lowercase alphanumerics and single hyphens, not at either end. */
const NAME = /^(?!-)(?!.*--)[a-z0-9-]{1,64}(?<!-)$/;

/** `folder` is the plugin's directory when the caller knows it; the specification wants `name` to match it. A
 * runtime whose own root is a plugin folder (the browser runtime) sees its manifest as `/SKILL.md` and passes none. */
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

/** A plugin as it is read: its manifest, and the schemas it brings. */
export type Plugin = { manifest: PluginManifest; schemas: SchemaModel[] };

/** What of a plugin did not read: its `SKILL.md`, or a schema it declares. */
export type PluginFailure = { sourceName: string; message: string };

/**
 * The plugins whose `SKILL.md` texts `manifests` holds, each by its folder's name, read with the schemas they declare,
 * in the order of their names. `schemaText(folder, file)` gives a declared schema's text, and undefined when the plugin
 * holds no such file. What does not read is a failure rather than an exception: a plugin whose manifest does not is
 * left out, and so is a schema that does not. Wherever plugins are read (the apps' bundle, a folder of installed ones,
 * the specs' disk), this is how.
 */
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
