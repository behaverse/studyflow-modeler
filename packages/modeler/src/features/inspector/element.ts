import type { Element, StudyModel } from '@core/model/index';
import { elementLabel, typeLabel } from '@modeler/app/elementLabel';

/** The inspected element's type name: its schema type when it has one, else its BPMN type. */
export function getTypeName(model: StudyModel, element: Element): string {
  return model.extensionType(element) || model.host(element) || '';
}

/** The inspected element's type as its header says it (`Text Annotation`). */
export function typeLabelOf(model: StudyModel, element: Element): string {
  return typeLabel(getTypeName(model, element));
}

/** Whether the inspected element has a name of its own, for its header to lead with. */
export function isNamed(model: StudyModel, element: Element): boolean {
  const name = model.attribute(element, 'name');
  return typeof name === 'string' && name.trim() !== '';
}

export function resolveDisplayName(model: StudyModel, element: Element): string {
  return elementLabel(model.attribute(element, 'name'), getTypeName(model, element));
}

/** A React key for "this inspected element" that survives its own edits: the study model's element is another
 * object after each one, so it is its id. */
export function elementKey(element: { id?: unknown } | null | undefined): string {
  return element && typeof element.id === 'string' ? `el:${element.id}` : 'none';
}
