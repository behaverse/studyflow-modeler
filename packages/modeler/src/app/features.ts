/**
 * The features the page runs with. Boot resolves the list it is handed against the Settings (`resolveFeatures`) and
 * keeps the answer here, once, before anything renders; the core then reads a point of the features that are on
 * through `contributions`, called as it is needed and never as a module loads, before boot has kept anything.
 */

import { cell } from '@modeler/app/cell';
import type { Feature, FeatureModule, View } from '@modeler/app/feature';

/** Why a feature is off: switched off in the Settings, or one it needs is off. */
export type FeatureOff = { switchedOff: true } | { needs: string };

/** A feature, and whether it is on. */
export type FeatureState = { module: FeatureModule; off?: FeatureOff };

/**
 * Every feature of `all`, in its order, on or off: off when `disabled` names it, or when a feature it needs is off. A
 * feature may need only one listed before it, and no two may share an id; a list that breaks either is refused.
 */
export function resolveFeatures(all: readonly FeatureModule[], disabled: readonly string[]): FeatureState[] {
  const states = new Map<string, FeatureState>();
  for (const module of all) {
    const { id, needs = [] } = module.feature;
    if (states.has(id)) throw new Error(`Two features are named '${id}'.`);
    const unlisted = needs.find((need) => !states.has(need));
    if (unlisted !== undefined) throw new Error(`The feature '${id}' needs '${unlisted}', which is not listed before it.`);
    const offNeed = needs.find((need) => states.get(need)!.off);
    const off: FeatureOff | undefined = disabled.includes(id) ? { switchedOff: true } : offNeed !== undefined ? { needs: offNeed } : undefined;
    states.set(id, off ? { module, off } : { module });
  }
  return [...states.values()];
}

const kept = cell<readonly FeatureState[]>([]);

/** Boot's alone: the features this page runs with. */
export function keepFeatures(states: readonly FeatureState[]): void {
  kept.set(states);
}

/** Every feature boot was handed, on or off. */
export function featureStates(): readonly FeatureState[] {
  return kept.get();
}

/** The features that are on, in the list's order. */
export function activeFeatures(): FeatureModule[] {
  return kept.get().filter((state) => !state.off).map((state) => state.module);
}

/** The points a feature fills with a list. */
export type Point = { [K in keyof Feature]-?: NonNullable<Feature[K]> extends readonly unknown[] ? (K extends 'needs' ? never : K) : never }[keyof Feature];

/** One point, over the features that are on, in the list's order. */
export function contributions<K extends Point>(point: K): NonNullable<Feature[K]>[number][] {
  return activeFeatures().flatMap(({ feature }) => (feature[point] ?? []) as NonNullable<Feature[K]>[number][]);
}

/** The views the features that are on give, in the list's order: a feature's list of several is read as this is called. */
export function featureViews(): View[] {
  return contributions('views').flatMap((view) => (typeof view === 'function' ? view() : [view]));
}
