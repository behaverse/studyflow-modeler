/** The app's own features are listed as plugins too; a line with no switch says why it has none. */

import { firstSentence } from '@core/naming';
import type { SchemaInfo } from '@core/notation/manifest';
import type { PluginFailure } from '@core/notation/plugin';
import type { FeatureState } from '@modeler/app/features';
import type { SchemaSourceId } from '@modeler/app/schemaSources';

export type ShippedPlugin = { name: string; description: string; schemas: readonly SchemaInfo[] };

/** `description` is what the plugin says of itself; `blurb` is the schema's. */
export type InstalledPlugin = { plugin: string; description: string; prefix: string; blurb: string };

export type PluginLine = {
  /** The plugin's name; for one of the app's own, its folder's. */
  id: string;
  /** Where it comes from, which with its name tells it from every other line. */
  from: 'shipped' | 'installed' | 'app';
  /** The first schema's blurb, else the feature's own description, else the first sentence of the manifest's. */
  description: string;
  /** The features it needs, and whether each is off at the next load. */
  needs: readonly { id: string; off: boolean }[];
  /** The prefixes of the schemas it brings: what a shipped plugin's switch loads or leaves out. */
  schemas: readonly string[];
  /** In the registry's order, each once; `packaged` for the app's features and a plugin with no schema, `local` for an installed one. */
  sources: readonly SchemaSourceId[];
  /** On at the next load. */
  on: boolean;
  /** `held`: a needed feature is off, or it is a plugin's addition; `installed`: only the CLI removes it; `unread`: not read. */
  control: 'free' | 'held' | 'required' | 'installed' | 'unread';
  /** What is wrong with it, said in its description's place: why it was not read, or what compiling its schemas found. */
  problem?: string;
};

const PACKAGED: readonly SchemaSourceId[] = ['packaged'];
const LOCAL: readonly SchemaSourceId[] = ['local'];

function diagnosticsFor(diagnostics: readonly string[], prefix: string): string[] {
  return diagnostics.filter((diagnostic) => diagnostic.startsWith(`[${prefix} `) || diagnostic.startsWith(`[${prefix}]`));
}

/** A shipped plugin with no schema is left out unless what it adds needs a feature; then it is listed, held. */
export function pluginLines({ shipped, failures, installed, features, disabledSchemas, diagnostics, sources = {}, order = [] }: {
  shipped: readonly ShippedPlugin[];
  failures: readonly PluginFailure[];
  installed: readonly InstalledPlugin[];
  /** The plugins' among them, as the next load will have it. */
  features: readonly FeatureState[];
  disabledSchemas: readonly string[];
  /** What compiling the loaded schemas found wrong. */
  diagnostics: readonly string[];
  /** The registry source each shipped schema came from, by prefix, and the registry's order. */
  sources?: Readonly<Record<string, SchemaSourceId>>;
  order?: readonly SchemaSourceId[];
}): PluginLine[] {
  const off = new Set(features.filter((state) => state.off).map((state) => state.module.feature.id));
  const needsOf = (needs: readonly string[] = []) => needs.map((id) => ({ id, off: off.has(id) }));
  const sourcesOf = (schemas: readonly string[]) => order.filter((id) => schemas.some((prefix) => sources[prefix] === id));
  const found = (schemas: readonly string[]) => schemas.flatMap((prefix) => diagnosticsFor(diagnostics, prefix)).join('; ') || undefined;

  const unread = failures.map(({ sourceName, message }): PluginLine => (
    { id: sourceName, from: 'shipped', description: '', needs: [], schemas: [], sources: [], on: false, control: 'unread', problem: message }
  ));

  const ships = shipped.flatMap((plugin): PluginLine[] => {
    const needs = needsOf(features.find(({ module }) => module.plugin?.name === plugin.name)?.module.feature.needs);
    const schemas = plugin.schemas.map((schema) => schema.prefix);
    if (schemas.length === 0 && needs.length === 0) return [];
    const description = plugin.schemas.find((schema) => schema.description)?.description
      ?? features.find(({ module }) => module.plugin?.name === plugin.name)?.module.feature.description
      ?? firstSentence(plugin.description);
    const line = { id: plugin.name, from: 'shipped' as const, description, needs, schemas, sources: schemas.length > 0 ? sourcesOf(schemas) : PACKAGED, problem: found(schemas) };
    if (schemas.length === 0) return [{ ...line, on: !off.has(plugin.name), control: 'held' }];
    if (plugin.schemas.every((schema) => schema.required)) return [{ ...line, on: true, control: 'required' }];
    return [{ ...line, on: !schemas.some((prefix) => disabledSchemas.includes(prefix)), control: 'free' }];
  });

  const byPlugin = new Map<string, { description: string; blurb: string; schemas: string[] }>();
  for (const { plugin, description, prefix, blurb } of installed) {
    const known = byPlugin.get(plugin) ?? { description, blurb: '', schemas: [] };
    byPlugin.set(plugin, { ...known, blurb: known.blurb || blurb, schemas: [...known.schemas, prefix] });
  }
  const added = [...byPlugin].map(([id, { description, blurb, schemas }]): PluginLine => (
    { id, from: 'installed', description: blurb || firstSentence(description), needs: [], schemas, sources: LOCAL, on: true, control: 'installed', problem: found(schemas) }
  ));

  const own = features.filter(({ module }) => !module.plugin).map(({ module: { feature }, off: isOff }): PluginLine => {
    const needs = needsOf(feature.needs);
    return { id: feature.id, from: 'app', description: feature.description, needs, schemas: [], sources: PACKAGED, on: !isOff, control: needs.some((need) => need.off) ? 'held' : 'free' };
  });

  return [...unread, ...ships, ...added, ...own];
}
