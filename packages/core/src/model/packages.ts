/** The one place a metamodel is made. */
import { Metamodel, type PackageDef } from '@core/model/metamodel';
import { bpmnPackages } from '@core/notation/bpmn';
import { buildCatalog } from '@core/notation/compile';
import { toModdlePackages, type SchemaModel } from '@core/notation/moddlePackage';

/**
 * The packages and the catalog come from the same models, so they never differ. Of two schemas with one prefix the
 * first is kept, and the catalog's diagnostics say so.
 */
export function metamodelOf(models: readonly SchemaModel[] = []): Metamodel {
  const kept = models.filter((model, index) => models.findIndex((other) => other.prefix === model.prefix) === index);
  return new Metamodel([...bpmnPackages(), ...kept.map((model) => toModdlePackages(model, kept) as PackageDef)], buildCatalog([...models]));
}
