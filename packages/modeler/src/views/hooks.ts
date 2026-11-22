import { executeCommand } from '@modeler/commandBus';
import type { Editor } from '@modeler/editor/port';
import { closeView } from '@modeler/views/store';

/** A view's row pressed: the views dialog closed, and the row's element selected and shown on the canvas. */
export function showElement(editor: Editor, id: string): void {
  closeView();
  void executeCommand(editor, { type: 'GoToElement', id });
}
