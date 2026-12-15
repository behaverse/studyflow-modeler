/** A pick goes where the opener says; from the tools' + it arms a tool. A row dragged out drops where it is let go. */

import type { MouseEvent as ReactMouseEvent } from 'react';
import { BPMN } from '@core/constants';
import { isBpmnSubtypeOf } from '@core/notation';
import { addEntries, byKind, type AddEntry } from '@modeler/features/palette/catalog';
import { togglePin } from '@modeler/features/palette/pins';
import { templatePicture } from '@modeler/features/palette/templatePicture';
import { startCreate } from '@modeler/features/palette/usePaletteDrag';
import { elementOf, mustDragToAppend } from '@modeler/app/shape/add';
import type { PopupMenuItem, PopupMenuModel } from '@modeler/features/palette/popup/PopupMenu';
import type { PopupPosition } from '@modeler/features/palette/popupMenus';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** The tools' + (`pointer`), a double click (`point`), the selection's append (`element`) or a flow's + (`flow`). */
export type AddTo =
  | { kind: 'pointer' }
  | { kind: 'point'; at: { x: number; y: number } }
  | { kind: 'element'; id: string; name: string }
  | { kind: 'flow'; id: string; from: string; between: [string, string] };

/** The filter BPMN's own entries answer to; a plugin's answer to its prefix. */
const OWN = { id: 'bpmn', label: t('BPMN') };

/** Wide enough for the shipped plugins' filters on two rows. */
const PANEL_WIDTH = 340;

/** A pick by keyboard has no pointer, so the anchor's cursor stands in and the create gesture starts where the panel opened. */
function pointerEventFor(event: ReactMouseEvent, anchor: PopupPosition): MouseEvent {
  const native = (event as unknown as { nativeEvent?: MouseEvent })?.nativeEvent ?? (event as unknown as MouseEvent);
  if (typeof native?.clientX === 'number' && (native.clientX !== 0 || native.clientY !== 0)) return native;
  return new MouseEvent('mousemove', { clientX: anchor.cursor.x, clientY: anchor.cursor.y, bubbles: true });
}

/** Whether `entry` can follow the element `from`; a boundary event is offered for its drag, which finds it a host. */
function follows(modeler: Editor, from: string, entry: AddEntry): boolean {
  return mustDragToAppend(entry.bpmnType) || modeler.study.can('append', { from, ...elementOf(entry) }).ok;
}

/** Whether a flow can run through what `entry` adds: a flow node other than an event that starts, ends or waits on a host. */
function passesThrough(entry: AddEntry): boolean {
  return isBpmnSubtypeOf(entry.bpmnType, BPMN.FlowNode)
    && ![BPMN.StartEvent, BPMN.EndEvent, BPMN.BoundaryEvent].includes(entry.bpmnType as never);
}

/** What the panel's search field says a pick does: where it goes, else what the field searches. */
function placeholderFor(to: AddTo, what: 'elements' | 'templates'): string {
  if (to.kind === 'element') return t('Append to {name}', { name: to.name });
  if (to.kind === 'flow') return t('Between {from} and {to}', { from: to.between[0], to: to.between[1] });
  if (to.kind === 'point') return t('Add Here');
  return what === 'elements' ? t('Search elements') : t('Search templates');
}

export function addMenu(modeler: Editor, to: AddTo, pinned: readonly string[], anchor: PopupPosition): PopupMenuModel {
  const entries = addEntries(modeler.study.model.metamodel.catalog).filter((entry) => {
    if (to.kind === 'element') return follows(modeler, to.id, entry);
    // On a flow: a step the flow can run through, which takes a flow in and lets one out.
    if (to.kind === 'flow') return passesThrough(entry) && follows(modeler, to.from, entry);
    return true;
  });
  const elements = entries.filter((entry) => !entry.template);
  const templates = entries.filter((entry) => entry.template);
  const filters = new Map<string, string>();
  for (const entry of elements) filters.set(entry.plugin?.prefix ?? OWN.id, entry.plugin?.name ?? OWN.label);

  const row = (entry: AddEntry): PopupMenuItem => {
    const drag = (event: ReactMouseEvent): void => startCreate(modeler, entry, pointerEventFor(event, anchor));
    return {
      id: entry.id,
      label: entry.label,
      icon: entry.icon,
      keywords: entry.keywords,
      // A plugin's row names its plugin; BPMN's own go untagged, so the plugins' stand out.
      ...(entry.plugin ? { tag: entry.plugin.name } : {}),
      // Templates are few, and their cards name their plugin: only elements are narrowed by one.
      ...(entry.template
        ? { picture: () => templatePicture(entry.template!, modeler.study.model.metamodel) }
        : { filter: entry.plugin?.prefix ?? OWN.id }),
      title: entry.description ? `${entry.label}: ${entry.description}` : entry.label,
      pin: { pinned: pinned.includes(entry.id), toggle: () => togglePin(entry.id) },
      onDragStart: drag,
      onSelect: (event) => {
        if (to.kind === 'point') modeler.canvas.addAt(elementOf(entry), to.at);
        else if (to.kind === 'flow') modeler.canvas.insert(to.id, elementOf(entry));
        else if (to.kind === 'element' && !mustDragToAppend(entry.bpmnType)) modeler.canvas.append(to.id, elementOf(entry));
        else drag(event);
      },
    };
  };

  return {
    width: PANEL_WIDTH,
    search: true,
    views: [
      { id: 'elements', label: t('Elements'), placeholder: placeholderFor(to, 'elements') },
      { id: 'templates', label: t('Templates'), placeholder: placeholderFor(to, 'templates') },
    ],
    filters: [...filters].map(([id, label]) => ({ id, label })),
    ...(entries.length === 0 ? { emptyText: t('Nothing can follow this element') } : {}),
    sections: [
      ...byKind(elements).map(({ kind, entries: filed }) => ({ id: kind, name: kind, view: 'elements', items: filed.map(row) })),
      { id: 'templates', view: 'templates', layout: 'cards' as const, items: templates.map(row) },
    ],
  };
}
