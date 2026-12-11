/**
 * What an element is called where a person reads it: the chip of the selection, a row that shows it, the inspector's
 * header, a view's list. Its name, else its type's; never its id, which is the file's word for it and says nothing to a
 * reader (the inspector's General tab holds it, and the palette finds an element by it).
 */
import { toLocalName } from '@core/naming';
import { humanizeLabel } from '@core/notation';

/** A type as a person reads it: its own name without its schema's prefix, spaced (`bpmn:TextAnnotation` is `Text Annotation`). */
export function typeLabel(type: string): string {
  return humanizeLabel(toLocalName(type));
}

/** An element's name, else its type's (`typeLabel`): `type` is its schema type where it has one, else its BPMN type. */
export function elementLabel(name: unknown, type: string): string {
  return (typeof name === 'string' && name.trim()) || typeLabel(type);
}
