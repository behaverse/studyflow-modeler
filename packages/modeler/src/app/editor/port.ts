/**
 * The editor the app holds: the study and the canvas on it, plus the app services around them (its commands, simulation).
 * Built by `app/editor/mount.ts`. What the study says of itself (its revision, its undo history, its text, its metamodel)
 * is asked of the study.
 */

import type { Canvas, Study } from '@canvas/index.ts';
import type { FileLink } from '@modeler/app/diagram/link';
import type { CommandBus } from '@modeler/app/editor/bus';
import type { ReviewState } from '@modeler/app/review/store';

export type { Canvas, CommandBus };

export interface EditorSimulation {
  toggle(): void;
  isActive(): boolean;
  /** Holds the tokens where they are; `resume` lets them go on, `step` moves them to the next element they reach. */
  pause(): void;
  resume(): void;
  step(): void;
  isPaused(): boolean;
  /** Hear the simulation start, stop, pause and resume; answers what stops the hearing. */
  subscribe(listener: () => void): () => void;
}

export interface Editor {
  /** The canvas's drawing as a standalone SVG, drawn afresh, without the editor's chrome; with its pasted images when asked. */
  toSvg(options?: { pastedImages?: boolean }): string;
  /** The document, and every write on it: one command, one `edit`, one undo step. */
  study: Study;
  /** The view: its selection, scope and camera, by id. */
  canvas: Canvas;
  /** The file the study saves into, and how that file stands to the canvas. */
  link: FileLink;
  /** The version written into the linked file elsewhere that stands on the canvas for review, when one does. */
  review: ReviewState;
  /** The app's commands on this editor (`bus.ts`), whose handlers boot connects (`app/bus.ts`). */
  commands: CommandBus;
  simulation: EditorSimulation;
  destroy(): void;
}
