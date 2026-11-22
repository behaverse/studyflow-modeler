/**
 * The Add panel (`addMenu.ts`) where the canvas asks for it: after the selection (the `a` key), on a flow (its +), and at
 * a point on the canvas (a double-click on its background). The palette hears the canvas ask (`attachCanvasMenus`); a
 * drag out of the panel is the tools' create gesture (`PaletteStartCreate`), and what the panel adds, it adds through
 * `app/shape/add.ts`.
 */

import type { Editor } from '@modeler/app/editor/port';
import { ADD_HERE_MENU, APPEND_MENU, INSERT_MENU, openPopupMenu } from '@modeler/features/palette/popupMenus';

/** The Add panel beside the first of `ids`, appending to it. */
export function openAppendMenu(editor: Editor, ids: readonly string[]): void {
  const box = ids[0] === undefined ? undefined : editor.canvas.screenBox(ids[0]);
  if (!box) return;
  const x = box.x + box.width + 12;
  openPopupMenu(editor, APPEND_MENU, { x, y: box.y, cursor: { x, y: box.y + box.height / 2 } });
}

/** The Add panel where the + of the flow `edge` was pressed, putting a step on the flow. */
export function openInsertMenu(editor: Editor, edge: string, at: { x: number; y: number }): void {
  openPopupMenu(editor, INSERT_MENU, { ...at, cursor: { ...at } }, { subject: edge });
}

/** The Add panel at the point double-clicked, on screen, adding there. */
export function openAddMenu(editor: Editor, at: { x: number; y: number }): void {
  openPopupMenu(editor, ADD_HERE_MENU, { ...at, cursor: { ...at } });
}

/** Opens the Add panel wherever the canvas asks for it; answers what stops the hearing. */
export function attachCanvasMenus(editor: Editor): () => void {
  const stops = [
    editor.canvas.on('appendMenu', (ids) => openAppendMenu(editor, ids)),
    editor.canvas.on('addMenu', (at) => openAddMenu(editor, at)),
    editor.canvas.on('insertMenu', ({ edge, at }) => openInsertMenu(editor, edge, at)),
  ];
  return () => { for (const stop of stops) stop(); };
}
