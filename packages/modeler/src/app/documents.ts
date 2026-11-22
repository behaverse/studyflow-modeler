import type { TypeCatalog } from '@core/notation';
import { schemasOfSkill } from '@core/notation/loader';
import type { ReportingDocument } from '@modeler/app/feature';
import { activeFeatures } from '@modeler/app/features';

/**
 * The reporting documents the features that are on draw, in the list's order. A skill that ships a schema offers its
 * own while `catalog`, the open study's, holds that schema (Settings, Extensions), so switching the skill off takes its
 * documents away with its elements; a skill that ships none, or one of the app's features, always offers them.
 */
export function reportingDocuments(catalog: TypeCatalog): ReportingDocument[] {
  return activeFeatures()
    .filter(({ skill }) => {
      if (!skill) return true;
      const prefixes = schemasOfSkill(skill.name).map((model) => model.prefix);
      return prefixes.length === 0 || prefixes.some((prefix) => catalog.schemaFor(prefix) !== undefined);
    })
    .flatMap(({ feature }) => feature.documents ?? []);
}
