import { expect, test } from '@playwright/test';

import { Study } from '@canvas/index.ts';
import { xmlToStudy } from '@core/document';
import type { StudyModel } from '@core/model/index';
import { studyText } from '@core/model/yaml/text';
import { FileLink, type LinkStore } from '@modeler/app/diagram/link';
import type { Editor } from '@modeler/app/editor/port';
import { readTrail, stampTrailForExport, trailTimestamp } from '@modeler/app/provenance/trail';
import { freshMetamodel } from './schemas';
import { exampleXml } from './utils';

/** Stamping keeps the last stamp's revision on the link; this one keeps it nowhere. */
const NOWHERE: LinkStore = { read: async () => undefined, write: async () => true, forget: async () => {} };

/** Shipped examples may already carry a trail (rendering stamps them); build premises from one with none. */
async function untrailed(name: string): Promise<StudyModel> {
  const model = await xmlToStudy(await exampleXml(name), freshMetamodel());
  const root = model.primaryRoot()!;
  const kept = model.entries(root).filter((entry) => entry.type !== 'prov:Activity');
  if (kept.length > 0) root.extensionElements = kept;
  else delete root.extensionElements;
  return model;
}

test.describe('provenance trail', () => {
  test('a stamp joins the step it follows, so a save is no undo step of its own: one undo takes back the edit and its stamp; in no file, it is no change to save', async () => {
    const model = await untrailed('drawn_loop');
    const study = await Study.open(studyText(model.study, model.metamodel), { metamodel: freshMetamodel() });
    const modeler = { study, link: new FileLink(study, NOWHERE) } as unknown as Editor;
    // Saved as opened: the stamp is part of the load, nothing to undo.
    expect(stampTrailForExport(modeler, { tool: 'studyflow-modeler/test' })?.action).toBe('created');
    expect([readTrail(study.model).length, study.canUndo]).toEqual([1, false]);
    expect(modeler.link.dirty, 'a figure of a study nobody changed').toBe(false);
    study.rename({ id: 'Say', name: 'Say it once' });
    expect(stampTrailForExport(modeler, { tool: 'studyflow-modeler/test' })?.action).toBe('modified');
    expect(modeler.link.dirty, 'an edit, stamped').toBe(true);
    study.undo();
    expect([readTrail(study.model).length, study.model.get('Say')?.name]).toEqual([1, 'Say it again']);
    study.redo();
    expect([readTrail(study.model).length, study.model.get('Say')?.name]).toEqual([2, 'Say it once']);
  });

  test('stamps once per fact, not once per download', async () => {
    const model = await untrailed('drawn_loop');
    // Stamping reads the study model and decides off its revision counter; `edit()` bumps it.
    let revision = 0;
    const study = {
      get revision() { return revision; },
      on: () => () => {},
      root: { id: 'Root' },
      model,
      amend: (_id: string, write: (element: unknown, model: StudyModel) => void) => { write(model.primaryRoot(), model); revision += 1; return { ok: true }; },
    };
    const modeler = { study, link: new FileLink(study as never, NOWHERE) } as unknown as Editor;
    const edit = () => { revision += 1; };

    expect(stampTrailForExport(modeler, { tool: 'studyflow-modeler/test' })?.action).toBe('created');
    expect(readTrail(model)).toHaveLength(1);
    // The stamp is written in the machine's own timezone: an instant with its offset, not one rendering.
    expect(readTrail(model)[0].when).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/);
    expect(Date.parse(trailTimestamp(new Date('2026-07-31T10:00:00Z')))).toBe(Date.parse('2026-07-31T10:00:00Z'));

    expect(stampTrailForExport(modeler, { tool: 'studyflow-modeler/test' })).toBeUndefined();
    expect(readTrail(model)).toHaveLength(1);

    edit();
    expect(stampTrailForExport(modeler, { tool: 'studyflow-modeler/test' })?.action).toBe('modified');
    expect(readTrail(model)).toHaveLength(2);
    expect(stampTrailForExport(modeler, { tool: 'studyflow-modeler/test' })).toBeUndefined();

    // Reopened: an open moves the baseline with the revision, so a trail nobody edits is left untouched.
    edit();
    modeler.link.set({ stampedRevision: revision });
    expect(stampTrailForExport(modeler, { tool: 'studyflow-modeler/test' })).toBeUndefined();
    expect(readTrail(model)).toHaveLength(2);
  });
});
