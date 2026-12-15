import type { AppMode } from '@modeler/app/mode';

/** `selection` is `design` with the selection as context; `review` shows a version written into the file elsewhere. */
export type Face = 'home' | 'design' | 'selection' | 'simulation' | 'replay' | 'review';

export type FaceInput = {
  mode: AppMode;
  /** The study holds nothing yet but the start event a new study opens with. */
  blank: boolean;
  selected: number;
};

/** Computed, never set by hand: the first that applies wins. */
export function faceOf({ mode, blank, selected }: FaceInput): Face {
  if (mode === 'review') return 'review';
  if (mode === 'replay') return 'replay';
  if (mode === 'simulation') return 'simulation';
  if (blank) return 'home';
  if (selected > 0) return 'selection';
  return 'design';
}
