import { BPMN } from '@core/constants.ts';
import type { TypeCatalog } from '@core/notation/index.ts';

/** The BPMN types a study adds as shapes: what `add`, `append` and `replace` take as `type`. */
export const SHAPE_TYPES = [
  BPMN.StartEvent, BPMN.IntermediateCatchEvent, BPMN.IntermediateThrowEvent, BPMN.BoundaryEvent, BPMN.EndEvent,
  BPMN.Task, BPMN.UserTask, BPMN.ManualTask, BPMN.ServiceTask, BPMN.ScriptTask, BPMN.BusinessRuleTask,
  BPMN.SendTask, BPMN.ReceiveTask, BPMN.CallActivity, BPMN.SubProcess, BPMN.ChoreographyTask,
  BPMN.ExclusiveGateway, BPMN.ParallelGateway, BPMN.InclusiveGateway, BPMN.ComplexGateway, BPMN.EventBasedGateway,
  BPMN.DataObjectReference, BPMN.DataStoreReference, BPMN.Group, BPMN.TextAnnotation, BPMN.Participant,
] as const;

/** Without its title and description, an argument for `add`. */
export interface CatalogType {
  readonly type: string;
  readonly extension?: string;
  readonly title?: string;
  readonly description?: string;
}

/** A template to drop, by the id `add` and `append` take as `template`. */
export interface CatalogTemplate {
  readonly template: string;
  readonly title: string;
  readonly description?: string;
}

export interface Catalog {
  readonly types: readonly CatalogType[];
  readonly templates: readonly CatalogTemplate[];
}

/** Only the study's own schemas, for only those can its document hold; abstract types and traits are left out. */
export function installedCatalog({ schemas }: TypeCatalog): Catalog {
  const plain = SHAPE_TYPES.map((type) => ({ type }));
  const shapes: ReadonlySet<string> = new Set(SHAPE_TYPES);
  const extensions = schemas.flatMap((schema) => schema.types)
    .filter((entry) => entry.bpmnType && shapes.has(entry.bpmnType) && !entry.isAbstract && entry.style !== 'trait')
    .map((entry): CatalogType => ({
      type: entry.bpmnType!,
      extension: entry.name,
      title: entry.paletteLabel,
      ...(entry.description ? { description: entry.description } : {}),
    }));
  const templates = schemas.flatMap((schema) => schema.templates).map((template): CatalogTemplate => ({
    template: template.id,
    title: template.name,
    ...(template.description ? { description: template.description } : {}),
  }));
  return { types: [...plain, ...extensions], templates };
}
