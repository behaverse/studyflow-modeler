import type { TypeCatalog } from '@core/notation';
import { schemasOfPlugin } from '@core/notation/loader';
import type { ReportingDocument } from '@modeler/app/feature';
import { activeFeatures } from '@modeler/app/features';

/**
 * The reporting documents the features that are on draw, in the list's order. A plugin that ships a schema offers its
 * own while `catalog`, the open study's, holds that schema (Settings, Advanced), so switching the plugin off takes its
 * documents away with its elements; a plugin that ships none, or one of the app's features, always offers them.
 */
export function reportingDocuments(catalog: TypeCatalog): ReportingDocument[] {
  return activeFeatures()
    .filter(({ plugin }) => {
      if (!plugin) return true;
      const prefixes = schemasOfPlugin(plugin.name).map((model) => model.prefix);
      return prefixes.length === 0 || prefixes.some((prefix) => catalog.schemaFor(prefix) !== undefined);
    })
    .flatMap(({ feature }) => feature.documents ?? []);
}
