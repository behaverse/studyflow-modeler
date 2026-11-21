/** Facts about an element that follow from its type's name: the data associations, an event's definition, a schema's defaults and attributes. */
import { BPMN } from '@core/constants';
import type { Element } from '@core/model/index';
import type { TypeCatalog } from '@core/notation';

export { getAttributeSpec } from '@core/element/attributes';

/** Which way the data flows, relative to the activity. */
export type DataAssociationDirection = 'input' | 'output';

/** Whether `type` is one of the two data-association types. */
export function isDataAssociationType(type: string): boolean {
  return type === BPMN.DataInputAssociation || type === BPMN.DataOutputAssociation;
}

/** The list property on the activity a direction's associations are filed under. */
export function associationPropertyFor(direction: DataAssociationDirection): string {
  return direction === 'input' ? 'dataInputAssociations' : 'dataOutputAssociations';
}

/** The type of an event's first definition (`'bpmn:TimerEventDefinition'`), or `undefined` for a plain event. */
export function eventDefinitionTypeOf(event: Partial<Element> | undefined): string | undefined {
  const definitions = event?.eventDefinitions;
  const first = Array.isArray(definitions) ? definitions[0] : undefined;
  return first && typeof first === 'object' && !Array.isArray(first) && typeof first.type === 'string' ? first.type : undefined;
}

/** The defaults the schema type `typeName` declares in `catalog`, by their qualified names (`cognitive:platform`). */
export function getDefaults(catalog: TypeCatalog, typeName: string): Record<string, any> {
  return { ...catalog.defaultsOf(typeName) };
}
