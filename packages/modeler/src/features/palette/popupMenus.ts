/**
 * The app's popup menus, by id, and the one that is open.
 *
 * `openPopupMenu(modeler, id, …)` names a menu and hands over anchor geometry; app chrome (`features/palette/popup/PopupMenus.tsx`)
 * follows `openMenu` and renders it. So the context pad, the command palette and the canvas's events open a menu
 * without importing a component. The tools' own + renders its Add panel itself (`features/palette/Palette.tsx`), beside the
 * tools.
 */

import { cell } from '@modeler/app/cell';
import type { Editor } from '@modeler/app/editor/port';

/** The Add panel, appending to the selection: the pad's append, the `a` key. */
export const APPEND_MENU = 'bpmn-append';
/** The Add panel, adding where the canvas was double-clicked. */
export const ADD_HERE_MENU = 'add-here';
/** The Add panel, putting a step on a flow, between its ends: the flow's +. */
export const INSERT_MENU = 'insert';
export const REPLACE_MENU = 'bpmn-replace';
/** Element colours and text styles in one menu, opened by the context pad's paintbrush. The id still says `color-picker` because the e2e specs use it. */
export const COLOR_MENU = 'color-picker';

export type PopupMenuId = typeof APPEND_MENU | typeof ADD_HERE_MENU | typeof INSERT_MENU | typeof REPLACE_MENU | typeof COLOR_MENU;

export type PopupPosition = {
  x: number;
  y: number;
  cursor: { x: number; y: number };
};

export type PopupOptions = {
  title?: string;
  /** What the menu acts on when it is not the selection: the flow an insert goes on. */
  subject?: string;
  width?: number;
  search?: boolean;
};

export type OpenMenu = {
  id: PopupMenuId;
  position: PopupPosition;
  options?: PopupOptions;
  /**
   * The selection as the menu opened: the ids append, replace and colour act on. The menu is chrome outside the
   * diagram, and what it acts on must not drift while it is open.
   */
  ids: readonly string[];
};

/** The menu that is open, if any: one at a time. */
export const openMenu = cell<OpenMenu | null>(null);

/** Open the menu `id` at `position`, on the selection as it stands; it takes the place of one already open. */
export function openPopupMenu(modeler: Editor, id: PopupMenuId, position: PopupPosition, options?: PopupOptions): void {
  openMenu.set({ id, position, options, ids: [...modeler.canvas.selection] });
}

export function closePopupMenu(): void {
  openMenu.set(null);
}
