import new_diagram from '#assets/new_diagram.studyflow.yaml?raw';
import { openStudy } from '@modeler/app/open/openFile';
import type { Editor } from '@modeler/app/editor/port';

/** Opened as a file is, from no file. */
export const newStudy = (modeler: Editor): Promise<boolean> => openStudy(modeler, { filename: '', content: new_diagram });
