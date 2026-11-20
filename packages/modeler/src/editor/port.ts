/**
 * The editor the app holds: the study and the canvas on it, plus the app services around them (the bus, simulation).
 * Built by `editor/mount.ts`. What the study says of itself (its revision, its undo history, its text, its metamodel)
 * is asked of the study.
 */

import type { Canvas, Study } from '@canvas/index.ts';
import type { FileLink } from '@modeler/diagram/link';
import type { EventBus } from '@modeler/editor/bus';

export type { Canvas, EventBus };

export interface EditorSimulation {
  toggle(): void;
  isActive(): boolean;
  /** Holds the tokens where they are; `resume` lets them go on, `step` moves them to the next element they reach. */
  pause(): void;
  resume(): void;
  step(): void;
  isPaused(): boolean;
}

export interface Editor {
  /**
   * Put the study `text` spells, a `.studyflow.yaml` or BPMN XML, in place of this one, read with this one's
   * metamodel; the history starts over. `onWarning` hears what reading it could not place; `pastedImages` are the
   * bytes of the images it names.
   */
  open(text: string, onWarning?: (message: string) => void, pastedImages?: ReadonlyMap<string, Uint8Array>): Promise<void>;
  /** The canvas's drawing as a standalone SVG, drawn afresh, without the editor's chrome; with its pasted images when asked. */
  toSvg(options?: { pastedImages?: boolean }): string;
  /** The document, and every write on it: one command, one `edit`, one undo step. */
  study: Study;
  /** The view: its selection, scope and camera, by id. */
  canvas: Canvas;
  /** The file the study saves into, and how that file stands to the canvas. */
  link: FileLink;
  /** The app's bus: the canvas's and the study's events, forwarded, and the commands. */
  events: EventBus;
  simulation: EditorSimulation;
  destroy(): void;
}
