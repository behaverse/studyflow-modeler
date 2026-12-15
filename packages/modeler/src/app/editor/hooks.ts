/** Each hook reads its value from the owner it subscribes to, so a view holds no copy that can fall behind. */

import { useCallback, useSyncExternalStore } from 'react';
import type { Metamodel } from '@core/model/metamodel';
import type { Editor } from '@modeler/app/editor/port';
import type { Review } from '@modeler/app/review/store';

/** Changes when a plugin turned on reads the study again with more schemas. */
export function useMetamodel(editor: Editor): Metamodel {
  const subscribe = useCallback((onChange: () => void) => editor.study.on('change', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.study.model.metamodel);
}

export function useReview(editor: Editor): Review | undefined {
  return useSyncExternalStore(editor.review.subscribe, editor.review.get);
}

/** The canvas's own array, the same one until the selection changes. */
export function useSelection(editor: Editor): readonly string[] {
  const subscribe = useCallback((onChange: () => void) => editor.canvas.on('select', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.canvas.selection);
}

/** `undefined` at the top of the diagram. */
export function useScope(editor: Editor): string | undefined {
  const subscribe = useCallback((onChange: () => void) => editor.canvas.on('scope', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.canvas.scope);
}

/** Moves with every change: an edit, an undo, a redo, a load. */
export function useRevision(editor: Editor): number {
  const subscribe = useCallback((onChange: () => void) => editor.study.on('change', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.study.revision);
}
