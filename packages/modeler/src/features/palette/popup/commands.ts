/**
 * The three commands that open the Add panel (`addMenu.ts`) in place: after the selection (the `a` key), on a flow (its
 * +), and at a point on the canvas (a double-click on its background). A drag out of the panel is the tools' create
 * gesture (`PaletteStartCreate`); what the panel adds, it adds through `app/shape/add.ts`.
 */

import { ADD_HERE_MENU, APPEND_MENU, INSERT_MENU, openPopupMenu } from '@modeler/features/palette/popupMenus';
import type { Editor } from '@modeler/app/editor/port';

export type OpenAppendMenuCommand = {
  type: 'OpenAppendMenu';
  ids: string[];
};

/** The canvas's `a` key, forwarded by `app/editor/mount.ts`: the Add panel beside the first element, appending to it. */
export function runOpenAppendMenu(modeler: Editor, command: OpenAppendMenuCommand): void {
  const box = command.ids[0] === undefined ? undefined : modeler.canvas.screenBox(command.ids[0]);
  if (!box) return;
  const x = box.x + box.width + 12;
  openPopupMenu(modeler, APPEND_MENU, { x, y: box.y, cursor: { x, y: box.y + box.height / 2 } });
}

export type OpenInsertMenuCommand = {
  type: 'OpenInsertMenu';
  /** The flow whose + was pressed. */
  edge: string;
  at: { x: number; y: number };
};

/** A press on a flow's +, forwarded by `app/editor/mount.ts`: the Add panel there, putting a step on the flow. */
export function runOpenInsertMenu(modeler: Editor, command: OpenInsertMenuCommand): void {
  openPopupMenu(modeler, INSERT_MENU, { ...command.at, cursor: { ...command.at } }, { subject: command.edge });
}

export type OpenAddMenuCommand = {
  type: 'OpenAddMenu';
  /** The point double-clicked, on screen. */
  at: { x: number; y: number };
};

/** A double-click on the canvas's background, forwarded by `app/editor/mount.ts`: the Add panel there, adding there. */
export function runOpenAddMenu(modeler: Editor, command: OpenAddMenuCommand): void {
  openPopupMenu(modeler, ADD_HERE_MENU, { ...command.at, cursor: { ...command.at } });
}
