import type { Editor } from '@modeler/app/editor/port';
import { goToElement } from '@modeler/app/shape/goToElement';
import { closeView } from '@modeler/app/views/store';

export function showElement(editor: Editor, id: string): void {
  closeView();
  goToElement(editor, id);
}
