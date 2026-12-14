/**
 * Settings' Plugins list (the Advanced page): a line a plugin, whether it ships with the app, was installed beside the
 * CLI (`studyflow plugin add`) or is one of the app's own features, which the page calls plugins too. A shipped
 * plugin's switch is its vocabulary's (`disabledSchemas`: on, it loads at once; off, at the next load), a feature's is
 * its own, for the next load (`disabledFeatures`); a line with no switch says why it has none.
 */

import { firstSentence } from '@core/naming';
import type { SchemaInfo } from '@core/notation/manifest';
import type { PluginFailure } from '@core/notation/plugin';
import type { FeatureState } from '@modeler/app/features';
import type { SchemaSourceId } from '@modeler/app/schemaSources';

/** A shipped plugin as the list reads it: its manifest's name and description, and the schemas it brings. */
export type ShippedPlugin = { name: string; description: string; schemas: readonly SchemaInfo[] };

/** A schema installed beside the CLI: its prefix and its blurb, the plugin it is of, and what that plugin says of itself. */
export type InstalledPlugin = { plugin: string; description: string; prefix: string; blurb: string };

export type PluginLine = {
  /** The plugin's name; for one of the app's own, its folder's. */
  id: string;
  /** Where it comes from, which with its name tells it from every other line. */
  from: 'shipped' | 'installed' | 'app';
  /** What it gives, in a few words: the blurb of the first schema it brings, else what it adds to the app says of itself,
   *  else the first sentence of what it says of itself. */
  description: string;
  /** The features it needs, and whether each is off at the next load. */
  needs: readonly { id: string; off: boolean }[];
  /** The prefixes of the schemas it brings: what a shipped plugin's switch loads or leaves out. */
  schemas: readonly string[];
  /** Where it came from, in the registry's order, each once: the sources a shipped plugin's schemas came from; the
   *  packaged app, for one that brings no schema and for the app's own features; this machine, for an installed one. */
  sources: readonly SchemaSourceId[];
  /** On at the next load. */
  on: boolean;
  /**
   * Its switch: the person's (`free`); held where it stands (`held`), because a feature it needs is off, or because it
   * is what a plugin adds to the app, on while what it needs is; or none, because the app requires it (`required`), it
   * is installed beside the CLI, which alone removes it (`installed`), or it could not be read (`unread`).
   */
  control: 'free' | 'held' | 'required' | 'installed' | 'unread';
  /** What is wrong with it, said in its description's place: why it was not read, or what compiling its schemas found. */
  problem?: string;
};

const PACKAGED: readonly SchemaSourceId[] = ['packaged'];
const LOCAL: readonly SchemaSourceId[] = ['local'];

/** Those of `diagnostics`, what compiling the loaded schemas found wrong, that are about the schema `prefix`. */
function diagnosticsFor(diagnostics: readonly string[], prefix: string): string[] {
  return diagnostics.filter((diagnostic) => diagnostic.startsWith(`[${prefix} `) || diagnostic.startsWith(`[${prefix}]`));
}

/**
 * The list's lines: what was not read, the shipped plugins in the order given, the installed ones, then the app's own
 * in the features' order. A shipped plugin with no schema has nothing to switch and is left out, unless what it adds to
 * the app needs a feature: it is listed then, held, and its need marked while it is off.
 */
export function pluginLines({ shipped, failures, installed, features, disabledSchemas, diagnostics, sources = {}, order = [] }: {
  shipped: readonly ShippedPlugin[];
  failures: readonly PluginFailure[];
  installed: readonly InstalledPlugin[];
  /** Every feature the page was handed, the plugins' among them, as the next load will have it. */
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
