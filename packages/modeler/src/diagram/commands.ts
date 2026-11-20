import new_diagram from '#assets/new_diagram.studyflow.yaml?raw';
import { notify } from '@modeler/app/noticeStore';
import { openStudy } from '@modeler/open/openFile';
import type { Editor } from '@modeler/editor/port';

export type ResetZoomCommand = {
  type: 'ResetZoom';
};

export function runResetZoom(modeler: Editor, _command: ResetZoomCommand): void {
  modeler.canvas.zoom('fit');
}

export type TidyLayoutCommand = {
  type: 'TidyLayout';
};

/** Lay the diagram out afresh as one edit (the study's `layout`), and fit it. */
export function runTidyLayout(modeler: Editor, _command: TidyLayoutCommand): void {
  const result = modeler.study.layout();
  if (!result.ok) notify('error', `Tidy Layout failed: ${result.reason}`);
  else modeler.canvas.zoom('fit');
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
