import type { Element, StudyModel } from '@core/model/index';
import { elementLabel, typeLabel } from '@modeler/app/elementLabel';
import { namedBy } from '@modeler/features/inspector/stateProperties';

/** Its schema type when it has one, else its BPMN type. */
export function getTypeName(model: StudyModel, element: Element): string {
  return model.extensionType(element) || model.host(element) || '';
}

/** As the header shows it (`Text Annotation`). */
export function typeLabelOf(model: StudyModel, element: Element): string {
  return typeLabel(getTypeName(model, element));
}

export function resolveDisplayName(model: StudyModel, element: Element): string {
  return elementLabel(model.attribute(namedBy(model, element), 'name'), getTypeName(model, element));
}

/** A React key that survives edits: the study model's element is a new object after each one. */
export function elementKey(element: { id?: unknown } | null | undefined): string {
  return element && typeof element.id === 'string' ? `el:${element.id}` : 'none';
}
