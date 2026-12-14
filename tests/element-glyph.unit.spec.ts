import { expect, test } from '@playwright/test';

import { BPMN } from '@core/constants';
import type { Element } from '@core/model/index';
import { BPMN_ICON_OVERRIDES, elementGlyph } from '@modeler/app/draw/icons';
import { ICONS } from '@modeler/app/icons';
import { freshMetamodel } from '@tests/schemas';

/**
 * An element's glyph in chrome, as the command palette's rows and the inspector's header show the elements they name:
 * the symbol the canvas draws on it, inside BPMN's shape where BPMN draws one; else its type's plain shape.
 */

const { catalog } = freshMetamodel();
const event = (type: string, definition?: string): Element =>
  ({ type, ...(definition ? { eventDefinitions: [{ type: definition }] } : {}) }) as Element;

const ROWS: [string, Element, string][] = [
  ['a plain task, its plain box', { type: BPMN.Task }, ICONS.bpmnTask],
  ['a user task, the person the canvas draws on it', { type: BPMN.UserTask }, BPMN_ICON_OVERRIDES[BPMN.UserTask]],
  ['a start event that waits for nothing, its plain ring', event(BPMN.StartEvent), ICONS.bpmnStartEvent],
  ['a timer start, the clock in the start ring', event(BPMN.StartEvent, BPMN.TimerEventDefinition), `${BPMN_ICON_OVERRIDES[BPMN.TimerEventDefinition]} bpmn-start`],
  ['an error end, the filled bolt it throws in the end ring', event(BPMN.EndEvent, BPMN.ErrorEventDefinition), `${BPMN_ICON_OVERRIDES['bpmn:ErrorEventDefinition:end']} bpmn-end`],
  ['a message boundary, the envelope in the double ring', event(BPMN.BoundaryEvent, BPMN.MessageEventDefinition), `${BPMN_ICON_OVERRIDES[BPMN.MessageEventDefinition]} bpmn-intermediate`],
  ['an exclusive gateway, its X in the diamond', { type: BPMN.ExclusiveGateway }, `${BPMN_ICON_OVERRIDES[BPMN.ExclusiveGateway]} bpmn-gateway`],
  ['a plugin\'s gateway, its schema\'s icon in the diamond of the type it wraps', { type: 'cognitive:RandomGateway' }, `${catalog.getType('cognitive:RandomGateway')?.iconClass} bpmn-gateway`],
  ['a data object, the document', { type: BPMN.DataObjectReference }, ICONS.document],
  ['a flow, the arrow the canvas draws it as', { type: BPMN.SequenceFlow }, ICONS.flow],
  ['a note, its bracket', { type: BPMN.TextAnnotation }, ICONS.annotation],
  ['a study, which the canvas draws no symbol for: the plain square', { type: BPMN.Process }, ICONS.square],
];

for (const [title, element, glyph] of ROWS) {
  test(`glyph: ${title}`, () => {
    expect(elementGlyph(catalog, element)).toBe(glyph);
  });
}
