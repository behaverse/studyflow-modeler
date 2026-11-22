import { pressesShortcut } from '@modeler/app/commands/keys';
import { isKeyTaken } from '@modeler/app/composer/keys';
import type { Editor } from '@modeler/app/editor/port';
import { openView } from '@modeler/app/views/store';

/**
 * `p` on a selected element opens its provenance alone, in the views dialog, where nothing else takes the key (a field
 * being typed in, a dialog, a menu). The palette's own `p` opens every record. Answers what stops the listening.
 */
export function attachElementKey(editor: Editor): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isKeyTaken(event.target) || !pressesShortcut(event, { key: 'p' })) return;
    const selected = editor.canvas.selection;
    // A caption stands for what it captions.
    const record = selected.length === 1 ? editor.study.get(selected[0]) : undefined;
    const scopeId = record?.kind === 'label' ? record.owner : record?.id;
    if (!scopeId) return;
    event.preventDefault();
    openView('provenance', scopeId);
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
