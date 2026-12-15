/** Call `contributions` as needed, never as a module loads: boot keeps the features only before the first render. */

import { cell } from '@modeler/app/cell';
import type { Feature, FeatureModule, View } from '@modeler/app/feature';

export type FeatureOff = { switchedOff: true } | { needs: string };

export type FeatureState = { module: FeatureModule; off?: FeatureOff };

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

/** Boot's alone. */
export function keepFeatures(states: readonly FeatureState[]): void {
  kept.set(states);
}

export function featureStates(): readonly FeatureState[] {
  return kept.get();
}

export function activeFeatures(): FeatureModule[] {
  return kept.get().filter((state) => !state.off).map((state) => state.module);
}

/** The points a feature fills with a list. */
export type Point = { [K in keyof Feature]-?: NonNullable<Feature[K]> extends readonly unknown[] ? (K extends 'needs' ? never : K) : never }[keyof Feature];

export function contributions<K extends Point>(point: K): NonNullable<Feature[K]>[number][] {
  return activeFeatures().flatMap(({ feature }) => (feature[point] ?? []) as NonNullable<Feature[K]>[number][]);
}

export function featureViews(): View[] {
  return contributions('views').flatMap((view) => (typeof view === 'function' ? view() : [view]));
}
