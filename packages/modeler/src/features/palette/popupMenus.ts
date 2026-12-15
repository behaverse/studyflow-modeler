/** A menu opens by id, so the context pad, the command palette and the canvas open one without importing a component. */

import { cell } from '@modeler/app/cell';
import type { Editor } from '@modeler/app/editor/port';

/** The Add panel, appending to the selection: the pad's append, the `a` key. */
export const APPEND_MENU = 'bpmn-append';
/** The Add panel, adding where the canvas was double-clicked. */
export const ADD_HERE_MENU = 'add-here';
/** The Add panel, putting a step on a flow, between its ends: the flow's +. */
export const INSERT_MENU = 'insert';
/** The Change menu: what the selected shape can turn into, in place. */
export const REPLACE_MENU = 'replace';
/** Colours and text styles, from the context pad's paintbrush. */
export const STYLE_MENU = 'style';

export type PopupMenuId = typeof APPEND_MENU | typeof ADD_HERE_MENU | typeof INSERT_MENU | typeof REPLACE_MENU | typeof STYLE_MENU;

export type PopupPosition = {
  x: number;
  y: number;
  cursor: { x: number; y: number };
};

export type OpenMenu = {
  id: PopupMenuId;
  position: PopupPosition;
  /** What the menu acts on when it is not the selection: the flow an insert goes on. */
  subject?: string;
  /** The selection as the menu opened, so what append, replace and colour act on cannot drift while it is open. */
  ids: readonly string[];
};

export const openMenu = cell<OpenMenu | null>(null);

export function openPopupMenu(modeler: Editor, id: PopupMenuId, position: PopupPosition, subject?: string): void {
  openMenu.set({ id, position, subject, ids: [...modeler.canvas.selection] });
}

export function closePopupMenu(): void {
  openMenu.set(null);
}
