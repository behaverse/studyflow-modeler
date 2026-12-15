import type { TypeCatalog } from '@core/notation';
import { schemasOfPlugin } from '@core/notation/loader';
import type { Feature, FeatureModule } from '@modeler/app/feature';
import { activeFeatures, type Point } from '@modeler/app/features';

/**
 * One point, over the features that are on, as `contributions` reads it, but for what goes with a plugin's vocabulary:
 * its pages of Settings, its Save destinations, its reporting documents. A plugin that ships a schema gives its own
 * while `catalog`, the open study's, holds that schema (Settings, Advanced), so switching the plugin off takes them away
 * with its elements; a plugin that ships none, or one of the app's features, always gives them.
 */
export function offered<K extends Point>(point: K, catalog: TypeCatalog): NonNullable<Feature[K]>[number][] {
  return activeFeatures()
    .filter((module) => isLoaded(module, catalog))
    .flatMap(({ feature }) => (feature[point] ?? []) as NonNullable<Feature[K]>[number][]);
}

function isLoaded({ plugin }: FeatureModule, catalog: TypeCatalog): boolean {
  if (!plugin) return true;
  const prefixes = schemasOfPlugin(plugin.name).map((model) => model.prefix);
  return prefixes.length === 0 || prefixes.some((prefix) => catalog.schemaFor(prefix) !== undefined);
}
