/**
 * What a view reads off the editor, as it changes. Each hook subscribes to the owner of the value (the canvas for the
 * selection and the scope, the study for its revision and its metamodel, the editor for its review) and reads the
 * value from it, so a view holds no copy that can fall behind.
 */

import { useCallback, useSyncExternalStore } from 'react';
import type { Metamodel } from '@core/model/metamodel';
import type { Editor } from '@modeler/app/editor/port';
import type { Review } from '@modeler/app/review/store';

/** The metamodel the study is read with: another one once a plugin is turned on, which reads the study again with more schemas. */
export function useMetamodel(editor: Editor): Metamodel {
  const subscribe = useCallback((onChange: () => void) => editor.study.on('change', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.study.model.metamodel);
}

/** The version under review on the canvas, or none. */
export function useReview(editor: Editor): Review | undefined {
  return useSyncExternalStore(editor.review.subscribe, editor.review.get);
}

/** The ids selected on the canvas: the canvas's own array, the same one until the selection changes. */
export function useSelection(editor: Editor): readonly string[] {
  const subscribe = useCallback((onChange: () => void) => editor.canvas.on('select', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.canvas.selection);
}

/** The container the canvas is drilled into, by id; `undefined` at the top of the diagram. */
export function useScope(editor: Editor): string | undefined {
  const subscribe = useCallback((onChange: () => void) => editor.canvas.on('scope', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.canvas.scope);
}

/** The study's revision, which moves with every change of it (an edit, an undo, a redo, a load): what a view reads the study again on. */
export function useRevision(editor: Editor): number {
  const subscribe = useCallback((onChange: () => void) => editor.study.on('change', onChange), [editor]);
  return useSyncExternalStore(subscribe, () => editor.study.revision);
}
