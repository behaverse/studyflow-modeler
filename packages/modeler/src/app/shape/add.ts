
import type { NewElement, NewShape } from '@canvas/index.ts';
import { BPMN } from '@core/constants';

/** A boundary event needs an explicit host, so it can never be auto-placed. */
export function mustDragToAppend(bpmnType: string): boolean {
  return bpmnType === BPMN.BoundaryEvent;
}

/** What a tool, a pin, the pad or an Add panel entry adds. */
export type AddWhat = {
  bpmnType: string;
  extensionType?: string;
  attributes?: Record<string, unknown>;
  /** A template's id, in place of the shape. */
  template?: string;
};

/** Attributes only when it has some. */
export function newShape({ bpmnType, extensionType, attributes }: AddWhat): NewShape {
  return {
    type: bpmnType,
    ...(extensionType ? { extension: extensionType } : {}),
    ...(attributes && Object.keys(attributes).length > 0 ? { attributes } : {}),
  };
}

export function elementOf(what: AddWhat): NewElement {
  return what.template ? { template: what.template } : newShape(what);
}
