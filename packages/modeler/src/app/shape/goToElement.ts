import type { Editor } from '@modeler/app/editor/port';

/** The root is shown as the whole study with nothing selected, which the inspector shows it for. */
export function goToElement({ study, canvas }: Editor, id: string): void {
  const record = study.get(id);
  if (record?.kind === 'root') {
    canvas.setScope(undefined);
    canvas.select(null);
    return;
  }
  if (!record || record.kind === 'label') return;
  canvas.setScope(record.plane);
  canvas.select([record.id]);
  canvas.reveal(record.id);
}
