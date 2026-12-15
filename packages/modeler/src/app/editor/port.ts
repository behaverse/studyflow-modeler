
import type { Canvas, Study } from '@canvas/index.ts';
import type { FileLink } from '@modeler/app/diagram/link';
import type { ReviewState } from '@modeler/app/review/store';

export type { Canvas };

export interface EditorSimulation {
  toggle(): void;
  isActive(): boolean;
  /** `resume` lets the tokens go on, `step` moves them to the next element they reach. */
  pause(): void;
  resume(): void;
  step(): void;
  isPaused(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface Editor {
  /** Drawn afresh, without the editor's chrome; with its pasted images when asked. */
  toSvg(options?: { pastedImages?: boolean }): string;
  /** Every write goes through its verbs (`set`, `revise`): one call, one undo step. */
  study: Study;
  /** The view: its selection, scope and camera, by id. */
  canvas: Canvas;
  link: FileLink;
  /** A version written into the linked file elsewhere, standing on the canvas for review. */
  review: ReviewState;
  simulation: EditorSimulation;
  destroy(): void;
}
