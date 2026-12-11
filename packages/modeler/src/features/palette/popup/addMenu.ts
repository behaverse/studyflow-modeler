/**
 * The Add panel: every element and template the modeler can add (`features/palette/catalog.ts`), in two views. Elements are
 * found by name, narrowed by plugin and filed by kind; templates are cards, each a picture of what it drops
 * (`features/palette/templatePicture.ts`). Every entry has the pin that puts it in the tools column. Three places open it, and
 * each says what a pick does: the tools' + arms it as a tool does (it follows the pointer, and a click drops it), a double click
 * on the canvas puts it there, and the selection's append puts it after the selection, connected. A row dragged out
 * drops where it is let go, from any of them.
 */

import type { MouseEvent as ReactMouseEvent } from 'react';
import { BPMN } from '@core/constants';
import { isBpmnSubtypeOf } from '@core/notation';
import { executeCommand } from '@modeler/app/editor/bus';
import { addEntries, byKind, type AddEntry } from '@modeler/features/palette/catalog';
import { togglePin } from '@modeler/features/palette/pins';
import { templatePicture } from '@modeler/features/palette/templatePicture';
import { startCreate } from '@modeler/features/palette/usePaletteDrag';
import { mustDragToAppend, type AddWhat } from '@modeler/app/shape/add';
import type { PopupMenuItem, PopupMenuModel } from '@modeler/features/palette/popup/PopupMenu';
import type { PopupPosition } from '@modeler/features/palette/popupMenus';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** Where a pick goes: after the pointer (the tools' +), to a point on screen (a double click), after an element, or on a flow (its +), between its ends. */
export type AddTo =
  | { kind: 'pointer' }
  | { kind: 'point'; at: { x: number; y: number } }
  | { kind: 'element'; id: string; name: string }
  | { kind: 'flow'; id: string; from: string; between: [string, string] };

/** The filter BPMN's own entries answer to; a plugin's answer to its prefix. */
const OWN = { id: 'bpmn', label: t('BPMN') };

/** Wide enough for the shipped plugins' filters on two rows. */
const PANEL_WIDTH = 340;

function whatOf(entry: AddEntry): AddWhat {
  return {
    bpmnType: entry.bpmnType,
    ...(entry.extensionType ? { extensionType: entry.extensionType } : {}),
    ...(entry.attributes ? { attributes: entry.attributes } : {}),
    ...(entry.template ? { template: entry.template } : {}),
  };
}

/**
 * A mouse event the canvas's create gesture can read coordinates off. A pick by keyboard has no pointer, so the
 * anchor's own cursor stands in, and the gesture starts where the panel was opened from.
 */
function pointerEventFor(event: ReactMouseEvent, anchor: PopupPosition): MouseEvent {
  const native = (event as unknown as { nativeEvent?: MouseEvent })?.nativeEvent ?? (event as unknown as MouseEvent);
  if (typeof native?.clientX === 'number' && (native.clientX !== 0 || native.clientY !== 0)) return native;
  return new MouseEvent('mousemove', { clientX: anchor.cursor.x, clientY: anchor.cursor.y, bubbles: true });
}

/** Whether `entry` can follow the element `from`; a boundary event is offered for its drag, which finds it a host. */
function follows(modeler: Editor, from: string, entry: AddEntry): boolean {
  if (mustDragToAppend(entry.bpmnType)) return true;
  const what = entry.template ? { template: entry.template } : { type: entry.bpmnType, ...(entry.extensionType ? { extension: entry.extensionType } : {}) };
  return modeler.study.can('append', { from, ...what }).ok;
}

/** The search's prompt: what a pick does where it does something in place, else what the view holds. */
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

/** The panel for `to`, with `pinned` (the pinned entries' ids) marked, opened at `anchor`. */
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
    const what = whatOf(entry);
    const drag = (event: ReactMouseEvent): void => startCreate(modeler, what, pointerEventFor(event, anchor));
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
        if (to.kind === 'point') void executeCommand(modeler, { type: 'AddElementAt', ...what, at: to.at });
        else if (to.kind === 'flow') void executeCommand(modeler, { type: 'InsertElement', into: to.id, ...what });
        else if (to.kind === 'element' && !mustDragToAppend(entry.bpmnType)) void executeCommand(modeler, { type: 'AppendElement', from: to.id, ...what });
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
