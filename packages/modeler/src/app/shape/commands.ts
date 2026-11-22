import type { FontPatch, StudyResult } from '@canvas/index.ts';
import { newShape } from '@modeler/app/shape/newShape';
import { swapChoreographyInitiator } from '@core/model/choreography';
import type { Editor } from '@modeler/app/editor/port';

/* Every command here names its elements by id, as the study's verbs do. */

export type SetColorCommand = {
  type: 'SetColor';
  ids: string[];
  color: { fill?: string; stroke?: string };
};

/** A caption paints in its owner's colour, so colouring a label colours the element it names. */
export function runSetColor(modeler: Editor, command: SetColorCommand): void {
  modeler.study.style({ ids: command.ids, ...command.color });
}

export type SetFontCommand = {
  type: 'SetFont';
  ids: string[];
  font: FontPatch;
};

/** Restyle captions (weight, slant, alignment, ink); a label restyles the element it names. */
export function runSetFont(modeler: Editor, command: SetFontCommand): void {
  modeler.study.style({ ids: command.ids, font: command.font });
}

export type DeleteElementsCommand = {
  type: 'DeleteElements';
  ids: string[];
};

/** Delete the elements and their closure (contents, incident edges), as one edit. */
export function runDeleteElements(modeler: Editor, command: DeleteElementsCommand): StudyResult {
  return modeler.study.remove({ ids: command.ids });
}

export type ReplaceElementCommand = {
  type: 'ReplaceElement';
  id: string;
  bpmnType: string;
  extensionType?: string;
  attributes?: Record<string, unknown>;
};

/** Retype the selected shape in place, keeping its name, position and flows, and select it. Returns its new id when the change took. */
export function runReplaceElement(modeler: Editor, command: ReplaceElementCommand): string | undefined {
  const { id } = modeler.study.replace({ id: command.id, ...newShape(command.bpmnType, command.extensionType, command.attributes) });
  if (id !== undefined) modeler.canvas.select(id);
  return id;
}

export type SwapChoreographyInitiatorCommand = {
  type: 'SwapChoreographyInitiator';
  id: string;
};

export function runSwapChoreographyInitiator(modeler: Editor, command: SwapChoreographyInitiatorCommand): void {
  modeler.study.revise(command.id, (task, model, ids) => swapChoreographyInitiator(model, task, ids));
}

export type ToggleDefaultFlowCommand = {
  type: 'ToggleDefaultFlow';
  id: string;
};

/** Mark a sequence flow as its source's `default`, or unmark it. A source has one default at most, so marking another flow moves the slash. */
export function runToggleDefaultFlow(modeler: Editor, command: ToggleDefaultFlowCommand): void {
  const { study } = modeler;
  const flow = study.get(command.id);
  if (flow?.kind !== 'edge' || flow.source === undefined) return;
  study.revise(flow.source, (source) => {
    if (source.default === flow.id) delete source.default;
    else source.default = flow.id;
  });
}

export type GoToElementCommand = {
  type: 'GoToElement';
  id: string;
};

/**
 * Show the element `id`: the plane that draws it, with it selected and brought to the middle of the view. The root is
 * shown as the whole study with nothing selected, which the inspector shows it for.
 */
export function runGoToElement(modeler: Editor, command: GoToElementCommand): void {
  const record = modeler.study.get(command.id);
  if (record?.kind === 'root') {
    modeler.canvas.setScope(undefined);
    modeler.canvas.select(null);
    return;
  }
  if (!record || record.kind === 'label') return;
  modeler.canvas.setScope(record.plane);
  modeler.canvas.select([record.id]);
  modeler.canvas.reveal(record.id);
}

export type RerouteFlowCommand = {
  type: 'RerouteFlow';
  id: string;
};

/** Draw a connection's route afresh, squarely between its ends and round what stands in the way, as one edit. */
export function runRerouteFlow(modeler: Editor, command: RerouteFlowCommand): void {
  modeler.study.reroute({ id: command.id });
}

export type StartConnectCommand = {
  type: 'StartConnect';
  from: string;
  event?: MouseEvent | any;
};

export function runStartConnect(modeler: Editor, command: StartConnectCommand): boolean {
  return modeler.canvas.startConnect(command.from, command.event);
}

export type ToggleExpandedCommand = {
  type: 'ToggleExpanded';
  id: string;
};

export function runToggleExpanded(modeler: Editor, command: ToggleExpandedCommand): boolean {
  const { study } = modeler;
  return (study.get(command.id)?.expanded === false ? study.expand({ id: command.id }) : study.collapse({ id: command.id })).ok;
}

export type DrillDownCommand = {
  type: 'DrillDown';
  id: string;
};

/** Show only the contents of an expandable container; the breadcrumb trail leads back out. */
export function runDrillDown(modeler: Editor, command: DrillDownCommand): boolean {
  return modeler.canvas.setScope(command.id);
}

export type UpdateAttributeCommand = {
  type: 'UpdateAttribute';
  element: { id?: unknown };
  attributeName: string;
  value: any;
};

export function runUpdateAttribute(modeler: Editor, command: UpdateAttributeCommand): void {
  modeler.study.set({ id: String(command.element.id), attribute: command.attributeName, value: command.value });
}

export type UpdateAttributesCommand = {
  type: 'UpdateAttributes';
  element: { id?: unknown };
  /** By attribute name; an empty value clears the attribute. */
  values: Record<string, unknown>;
};

/** Writes several attributes of one element as `UpdateAttribute` writes one, in one edit and one undo step. A modal
 * uses it to save two together (a schema's body and its format, a script and its language). */
export function runUpdateAttributes(modeler: Editor, command: UpdateAttributesCommand): void {
  const id = String(command.element.id);
  const steps = Object.entries(command.values).map(([attribute, value]) => ({ tool: 'set', args: { id, attribute, value: value === '' || value === undefined ? null : value } }));
  modeler.study.batch({ steps });
}
