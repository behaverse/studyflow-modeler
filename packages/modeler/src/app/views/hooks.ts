import { executeCommand } from '@modeler/app/editor/bus';
import type { Editor } from '@modeler/app/editor/port';
import { closeView } from '@modeler/app/views/store';

/** A view's row pressed: the views dialog closed, and the row's element selected and shown on the canvas. */
export function showElement(editor: Editor, id: string): void {
  closeView();
  void executeCommand(editor, { type: 'GoToElement', id });
}
