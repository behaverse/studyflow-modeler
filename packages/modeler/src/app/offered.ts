import type { TypeCatalog } from '@core/notation';
import { schemasOfPlugin } from '@core/notation/loader';
import type { Feature, FeatureModule } from '@modeler/app/feature';
import { activeFeatures, type Point } from '@modeler/app/features';

/** `contributions`, but a plugin with a schema gives these only while the open study's catalog holds that schema. */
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
