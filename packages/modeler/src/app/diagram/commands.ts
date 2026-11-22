import new_diagram from '#assets/new_diagram.studyflow.yaml?raw';
import { openStudy } from '@modeler/app/open/openFile';
import type { Editor } from '@modeler/app/editor/port';

/** Undo and redo, as bus commands. */
export type UndoCommand = { type: 'Undo' };
export type RedoCommand = { type: 'Redo' };

export function runUndo(modeler: Editor, _command: UndoCommand): void {
  modeler.study.undo();
}

export function runRedo(modeler: Editor, _command: RedoCommand): void {
  modeler.study.redo();
}

export type ResetZoomCommand = {
  type: 'ResetZoom';
};

export function runResetZoom(modeler: Editor, _command: ResetZoomCommand): void {
  modeler.canvas.zoom('fit');
}


export type NewDiagramCommand = {
  type: 'NewDiagram';
};

/** A new study in place of the one on the canvas: opened as a file is (`openStudy`), from no file. */
export async function runNewDiagram(modeler: Editor, _command: NewDiagramCommand): Promise<void> {
  await openStudy(modeler, { filename: '', content: new_diagram });
}

export type OpenDiagramCommand = {
  type: 'OpenDiagram';
  filename: string;
  content: string | ArrayBuffer;
};

/** The study `content` holds, a template's say, in place of the one on the canvas: in no file, and named after `filename` where it names itself nothing. */
export async function runOpenDiagram(modeler: Editor, command: OpenDiagramCommand): Promise<void> {
  await openStudy(modeler, { filename: command.filename, content: command.content });
}
