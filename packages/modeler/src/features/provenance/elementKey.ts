import { pressesShortcut } from '@modeler/app/commands/keys';
import { isKeyTaken } from '@modeler/app/composer/keys';
import type { Editor } from '@modeler/app/editor/port';
import { openView } from '@modeler/app/views/store';

/** `p` with one element selected opens its records alone; else the key falls to the palette's `p`, which opens all. */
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
