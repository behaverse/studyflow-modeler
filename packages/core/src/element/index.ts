import { BPMN } from '@core/constants';
import type { Element } from '@core/model/index';
import type { TypeCatalog } from '@core/notation';

export { getAttributeSpec } from '@core/element/attributes';

/** Relative to the activity. */
export type DataAssociationDirection = 'input' | 'output';

export function isDataAssociationType(type: string): boolean {
  return type === BPMN.DataInputAssociation || type === BPMN.DataOutputAssociation;
}

export function associationPropertyFor(direction: DataAssociationDirection): string {
  return direction === 'input' ? 'dataInputAssociations' : 'dataOutputAssociations';
}

/** `undefined` for a plain event. */
export function eventDefinitionTypeOf(event: Partial<Element> | undefined): string | undefined {
  const definitions = event?.eventDefinitions;
  const first = Array.isArray(definitions) ? definitions[0] : undefined;
  return first && typeof first === 'object' && !Array.isArray(first) && typeof first.type === 'string' ? first.type : undefined;
}

/** Keyed by qualified name (`cognitive:platform`). */
export function getDefaults(catalog: TypeCatalog, typeName: string): Record<string, any> {
  return { ...catalog.defaultsOf(typeName) };
}
