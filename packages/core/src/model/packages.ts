/** The one place a metamodel is made: of BPMN's own packages (`notation/bpmn.ts`) and the plugins' schemas. */
import { Metamodel, type PackageDef } from '@core/model/metamodel';
import { bpmnPackages } from '@core/notation/bpmn';
import { buildCatalog } from '@core/notation/compile';
import { toModdlePackages, type SchemaModel } from '@core/notation/moddlePackage';

/**
 * The metamodel of BPMN and the schemas `models` are: each schema's package, and the one catalog of what they say
 * beyond their packages, built from the same models so the two never differ. Of two schemas with one prefix the first
 * is kept, and the catalog's diagnostics say so.
 */
export function metamodelOf(models: readonly SchemaModel[] = []): Metamodel {
  const kept = models.filter((model, index) => models.findIndex((other) => other.prefix === model.prefix) === index);
  return new Metamodel([...bpmnPackages(), ...kept.map((model) => toModdlePackages(model, kept) as PackageDef)], buildCatalog([...models]));
}
