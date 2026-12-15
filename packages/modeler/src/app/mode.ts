/** The replay is kept here, and only the provenance opens and closes it; review and simulation are the editor's. */

import { useCallback, useSyncExternalStore } from 'react';
import { cell } from '@modeler/app/cell';
import type { Editor } from '@modeler/app/editor/port';

export type AppMode = 'edit' | 'simulation' | 'replay' | 'review';

const replaying = cell(false);

/** The run trail plays on the canvas, and the inspector yields to the replay's own panel. */
export function openReplay(): void {
  replaying.set(true);
}

export function exitReplay(): void {
  replaying.set(false);
}

export function modeOf(editor: Editor): AppMode {
  if (editor.review.get()) return 'review';
  if (replaying.get()) return 'replay';
  if (editor.simulation.isActive()) return 'simulation';
  return 'edit';
}

export function useMode(editor: Editor): AppMode {
  const subscribe = useCallback((onChange: () => void) => {
    const stops = [editor.review.subscribe(onChange), replaying.subscribe(onChange), editor.simulation.subscribe(onChange)];
    return () => { for (const stop of stops) stop(); };
  }, [editor]);
  return useSyncExternalStore(subscribe, () => modeOf(editor));
}
