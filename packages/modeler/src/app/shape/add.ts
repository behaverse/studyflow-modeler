/**
 * The commands that add an element in place: after another, on a flow, and at a point on the canvas. The Add panel runs
 * them where it was opened, and the composer's problem rows run the first to apply a problem's fix.
 */

import { newShape } from '@modeler/app/shape/newShape';
import type { NewElement } from '@canvas/index.ts';
import type { Editor } from '@modeler/app/editor/port';
import { BPMN } from '@core/constants';

/** A boundary event needs an explicit host, so it can never be auto-placed. */
export function mustDragToAppend(bpmnType: string): boolean {
  return bpmnType === BPMN.BoundaryEvent;
}

/** What an Add panel entry adds: a shape, or a template's elements. */
export type AddWhat = {
  bpmnType: string;
  extensionType?: string;
  attributes?: Record<string, unknown>;
  /** A template's id, in place of the shape. */
  template?: string;
};

function elementOf(what: AddWhat): NewElement {
  return what.template ? { template: what.template } : newShape(what.bpmnType, what.extensionType, what.attributes);
}

export type AppendElementCommand = AddWhat & {
  type: 'AppendElement';
  from: string;
};

/** Click-append: the canvas places the shape beside `from`, connects the two, selects it and opens its name. Returns its id. */
export function runAppendElement(modeler: Editor, command: AppendElementCommand): string | undefined {
  return modeler.canvas.append(command.from, elementOf(command)).id;
}

export type InsertElementCommand = AddWhat & {
  type: 'InsertElement';
  /** The sequence flow it goes on. */
  into: string;
};

/** Click-insert: the canvas puts the shape on the flow, between its ends, selects it and opens its name. Returns its id. */
export function runInsertElement(modeler: Editor, command: InsertElementCommand): string | undefined {
  return modeler.canvas.insert(command.into, elementOf(command)).id;
}

export type AddElementAtCommand = AddWhat & {
  type: 'AddElementAt';
  /** Where it lands, on screen (client coordinates): its centre. */
  at: { x: number; y: number };
};

/** Put the shape where the canvas was double-clicked, into what is under that point, as a drop there does. */
export function runAddElementAt(modeler: Editor, command: AddElementAtCommand): boolean {
  return modeler.canvas.addAt(elementOf(command), command.at);
}
