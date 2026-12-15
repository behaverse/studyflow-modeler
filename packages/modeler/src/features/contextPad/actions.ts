/** The pad and the command palette's Selection group both run their entries here, so they never differ under one name. */

import { newShape } from '@modeler/app/shape/add';
import { swapChoreographyInitiator } from '@core/model/choreography';
import { APPEND_MENU, STYLE_MENU, REPLACE_MENU, openPopupMenu, type PopupMenuId } from '@modeler/features/palette/index.ts';
import { contextPadEntries, type ContextPadAction, type ContextPadContext, type ContextPadEntry } from '@modeler/features/contextPad/entries';
import { BPMN } from '@core/constants';
import { isExpandable } from '@core/document/outline';
import type { ElementRecord } from '@canvas/index.ts';
import type { PaletteCommand } from '@modeler/app/commandPalette/types';
import type { Editor } from '@modeler/app/editor/port';

/** Marks a sequence flow as its source's default, or unmarks it; marking another moves the slash, one per source. */
function toggleDefaultFlow({ study }: Editor, id: string): void {
  const flow = study.get(id);
  if (flow?.kind !== 'edge' || flow.source === undefined) return;
  study.revise(flow.source, (source) => {
    if (source.default === flow.id) delete source.default;
    else source.default = flow.id;
  });
}

const MENUS: Partial<Record<ContextPadAction, PopupMenuId>> = {
  append: APPEND_MENU,
  replace: REPLACE_MENU,
  'set-color': STYLE_MENU,
};

/** A caption gets commands only as the whole selection: mixed with elements, "delete" has no single meaning. */
export function actionableSelection(modeler: Editor, ids: readonly string[]): ElementRecord[] {
  const records = ids.flatMap((id) => modeler.study.get(id) ?? []);
  const captions = records.filter((record) => record.kind === 'label').length;
  return captions === 0 || records.length === 1 ? records : [];
}

export function padContext(modeler: Editor, records: readonly ElementRecord[]): ContextPadContext {
  const { study } = modeler;
  const single = records.length === 1 ? records[0] : undefined;
  // An expandable type gets the toggle and the drill-down together; a pool toggles only while closed or empty, with no plane.
  const expandable = single?.kind === 'node' && isExpandable(single.type) ? single : undefined;
  const pool = single?.kind === 'node' && single.type === BPMN.Participant && (single.expanded === false || study.list({ within: single.id }).length === 0) ? single : undefined;
  // BPMN gives a `default` to exclusive, inclusive and complex gateways and activities; only their records carry one.
  const flow = single?.kind === 'edge' && single.type === BPMN.SequenceFlow ? single : undefined;
  const flowSource = flow?.source === undefined ? undefined : study.get(flow.source);
  const canToggleDefault = flowSource?.default !== undefined;
  const can = (tool: 'append' | 'connect' | 'replace', args: Record<string, unknown>): boolean => !!single && study.can(tool, args).ok;
  return {
    count: records.length,
    isShape: single?.kind === 'node',
    isConnection: single?.kind === 'edge',
    isLabel: single?.kind === 'label',
    canAppend: can('append', { from: single?.id }),
    canConnect: can('connect', { from: single?.id }),
    canAnnotate: can('append', { from: single?.id, type: BPMN.TextAnnotation }),
    canReplace: can('replace', { id: single?.id }),
    canToggleDefault,
    isDefault: canToggleDefault && !!flow && flowSource?.default === flow.id,
    isChoreographyTask: single?.type === BPMN.ChoreographyTask,
    isExpandable: !!expandable || !!pool,
    isExpanded: (expandable ?? pool)?.expanded !== false,
    hasPlane: !!expandable,
  };
}

/** `menuAt` is in client coordinates; `connect`, a drag out of the pad, is the pad's own. */
export function applyPadEntry(modeler: Editor, entry: ContextPadEntry, records: readonly ElementRecord[], menuAt?: { x: number; y: number }): void {
  const menu = MENUS[entry.action];
  if (menu) {
    if (menuAt) openPopupMenu(modeler, menu, { ...menuAt, cursor: { ...menuAt } });
    return;
  }
  const element = records.length === 1 ? records[0] : undefined;
  switch (entry.action) {
    case 'append.end-event':
    case 'append.text-annotation':
      if (element && entry.append) modeler.canvas.append(element.id, newShape(entry.append));
      return;
    case 'delete':
      // A caption is its owner's name, not an element: its trash clears the name, one undo step, as the file spells it.
      if (element?.kind === 'label') modeler.study.set({ id: element.owner!, attribute: 'name', value: '' });
      else modeler.study.remove({ ids: records.map((record) => record.id) });
      return;
    case 'flow.toggle-default':
      if (element) toggleDefaultFlow(modeler, element.id);
      return;
    case 'flow.reroute':
      if (element) modeler.study.reroute({ id: element.id });
      return;
    case 'choreography.swap-initiator':
      if (element) modeler.study.revise(element.id, (task, model, ids) => swapChoreographyInitiator(model, task, ids));
      return;
    case 'expand.toggle':
      if (element) modeler.study[modeler.study.get(element.id)?.expanded === false ? 'expand' : 'collapse']({ id: element.id });
      return;
    case 'drilldown':
      if (element) modeler.canvas.setScope(element.id);
      return;
    default:
      return;
  }
}

function commandLabel(entry: ContextPadEntry): string {
  return `${entry.title}${MENUS[entry.action] ? '...' : ''}`;
}

/** The pad's entries but its drag; none while a simulation plays, as the pad then stands down. */
export function selectionCommands(modeler: Editor): PaletteCommand[] {
  const records = modeler.simulation.isActive() ? [] : actionableSelection(modeler, modeler.canvas.selection);
  if (records.length === 0) return [];
  const box = modeler.canvas.screenBox(records[0].id);
  const menuAt = box && { x: Math.round(box.x + box.width + 12), y: Math.round(box.y) };
  return contextPadEntries(padContext(modeler, records))
    .filter((entry) => entry.action !== 'connect')
    .map((entry) => ({
      id: `selection-${entry.action}`,
      group: 'Selection',
      label: commandLabel(entry),
      icon: entry.icon,
      action: () => applyPadEntry(modeler, entry, records, menuAt),
    }));
}
