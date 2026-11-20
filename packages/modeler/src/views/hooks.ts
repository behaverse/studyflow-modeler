import { executeCommand } from '@modeler/commandBus';
import type { Editor } from '@modeler/editor/port';

/** A view's row pressed: its element selected on the canvas, and shown there. */
export function showElement(editor: Editor, id: string): void {
  void executeCommand(editor, { type: 'GoToElement', id });
}
