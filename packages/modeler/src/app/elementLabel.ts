/** An element is shown by its name, else its type's; never its id, which says nothing to a reader. */
import { toLocalName } from '@core/naming';
import { humanizeLabel } from '@core/notation';

/** `bpmn:TextAnnotation` reads `Text Annotation`. */
export function typeLabel(type: string): string {
  return humanizeLabel(toLocalName(type));
}

/** `type` is its schema type where it has one, else its BPMN type. */
export function elementLabel(name: unknown, type: string): string {
  return (typeof name === 'string' && name.trim()) || typeLabel(type);
}
