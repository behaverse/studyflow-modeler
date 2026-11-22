import { expect, test } from '@playwright/test';

import { Study } from '@canvas/index.ts';
import type { ExportFormat } from '@modeler/app/diagram/formats';
import { FileLink, type LinkStore, type StoredLink } from '@modeler/app/diagram/link';
import { freshMetamodel } from './schemas';

/**
 * The link between the open study and its file (`app/diagram/link.ts`), driven as saving and auto-save drive it. What the
 * nav bar says of each state is `file-state.unit.spec.ts`'s, and a page loaded again with a browser's own handles
 * `modeler.save.spec.ts`'s.
 */

const STUDY = `id: Defs
schemas: {}
Study_1:
  type: Process
  flowElements:
    Task_1:
      type: Task
      name: One
      bounds: 100 100 100 80
`;

/** A store of one link, as the browser's is. */
function memory(): LinkStore & { kept?: StoredLink } {
  const store: LinkStore & { kept?: StoredLink } = {
    read: async () => store.kept,
    write: async (link) => { store.kept = link; return true; },
    forget: async () => { store.kept = undefined; },
  };
  return store;
}

/** A file behind a handle: each write lands when the spec lets it (`land`), or fails when it is told to. */
function disk() {
  const file = { modified: 1000, writes: [] as string[], waiting: [] as (() => void)[], failing: false };
  const handle = {
    kind: 'file',
    name: 'pilot.studyflow.yaml',
    getFile: async () => new File([file.writes.at(-1) ?? ''], 'pilot.studyflow.yaml', { lastModified: file.modified }),
    createWritable: async () => {
      let text = '';
      return {
        write: async (part: string) => { text = part; },
        close: async () => {
          await new Promise<void>((resolve) => file.waiting.push(resolve));
          if (file.failing) throw new Error('disk full');
          file.writes.push(text);
          file.modified += 1000;
        },
        abort: async () => {},
      };
    },
  } as unknown as FileSystemFileHandle;
  /** Let the write that waits land, once it is waiting. */
  const land = async (): Promise<void> => {
    await expect.poll(() => file.waiting.length).toBeGreaterThan(0);
    file.waiting.shift()!();
  };
  return { file, handle, land };
}

const YAML = { id: 'studyflow' } as ExportFormat;

test('a write takes the edits made before it started and no other: one made while it is under way waits for the next, whatever becomes of that', async () => {
  const study = await Study.open(STUDY, { metamodel: freshMetamodel() });
  const store = memory();
  const link = new FileLink(study, store);
  const { file, handle, land } = disk();
  link.set({ file: { handle, name: handle.name, format: YAML, seenModified: file.modified }, savedRevision: study.revision });
  expect(link.get().state).toBe('clean');
  const save = () => link.write({ auto: true, encode: () => study.toYaml() });

  study.rename({ id: 'Task_1', name: 'Two' });
  expect(link.get().state).toBe('dirty');
  const first = save();
  await expect.poll(() => link.get().state).toBe('saving');
  // An edit while the first write is under way, and auto-save's next write behind it.
  study.rename({ id: 'Task_1', name: 'Three' });
  const second = save();

  await land();
  expect(await first).toEqual({ kind: 'saved' });
  expect(file.writes.at(-1)).toContain('name: Two');
  // The file holds Two, and the canvas Three: the first write landing says nothing of the edit it did not take.
  expect(link.dirty).toBe(true);

  // The second write fails: the edit is still unsaved, and the link says so to whoever would write it again.
  file.failing = true;
  await land();
  expect(await second).toMatchObject({ kind: 'failed', message: 'disk full' });
  expect([link.get().state, link.get().message, link.dirty]).toEqual(['error', 'disk full', true]);

  file.failing = false;
  const third = save();
  await land();
  expect(await third).toEqual({ kind: 'saved' });
  expect(file.writes.at(-1)).toContain('name: Three');
  expect([link.get().state, link.dirty]).toEqual(['clean', false]);
});

test('the link kept for the next load speaks of one copy of the study, and is picked up with that copy alone', async () => {
  const metamodel = freshMetamodel();
  const study = await Study.open(STUDY, { metamodel });
  const store = memory();
  const link = new FileLink(study, store);
  const { file, handle, land } = disk();
  link.set({ file: { handle, name: handle.name, format: YAML, seenModified: file.modified }, savedRevision: study.revision });
  // Nothing is kept of the link until a copy of the study is: what is kept says how the file stands to that copy.
  expect(store.kept).toBeUndefined();

  // A copy holding an edit the file does not is ahead of the file.
  study.rename({ id: 'Task_1', name: 'Two' });
  const two = study.revision;
  await link.keep({ digest: 'two', revision: two });
  expect(store.kept).toMatchObject({ copy: 'two', dirty: true, seenModified: 1000 });

  // A write carries a later revision into the file. A copy taken before it is older than the file, and no link goes
  // with it: the link before it would call that copy saved.
  study.rename({ id: 'Task_1', name: 'Three' });
  const saved = link.write({ auto: true, encode: () => study.toYaml() });
  await land();
  expect(await saved).toEqual({ kind: 'saved' });
  await link.keep({ digest: 'two, late', revision: two });
  expect(store.kept).toBeUndefined();
  // The copy of the revision the file holds is in step with it, as the write left the file.
  await link.keep({ digest: 'three', revision: study.revision });
  expect(store.kept).toMatchObject({ copy: 'three', dirty: false, seenModified: file.modified });

  // The page loaded again: the study comes back from a copy, and the link with it when it is the copy the link speaks of.
  const back = new FileLink(await Study.open(STUDY, { metamodel }), store);
  expect((await back.restore(() => YAML, 'three'))?.name).toBe(handle.name);
  expect(back.get().state).toBe('clean');
  // Another copy came back: the link is let go, for good.
  const other = new FileLink(await Study.open(STUDY, { metamodel }), store);
  expect(await other.restore(() => YAML, 'two')).toBeUndefined();
  expect([other.get().file, store.kept]).toEqual([null, undefined]);
});

test('a file that changed underneath stops auto-save, said once while it stands; a save a person asks for replaces it', async () => {
  const study = await Study.open(STUDY, { metamodel: freshMetamodel() });
  const link = new FileLink(study, memory());
  const { file, handle, land } = disk();
  link.set({ file: { handle, name: handle.name, format: YAML, seenModified: file.modified }, savedRevision: study.revision });

  // Something else writes the file.
  file.modified += 5000;
  study.rename({ id: 'Task_1', name: 'Two' });
  expect(await link.write({ auto: true, encode: () => study.toYaml() })).toEqual({ kind: 'conflict', news: true });
  expect(link.get().state).toBe('conflict');
  // An edit does not make the file any less changed, and the next tick of auto-save has nothing new to say.
  study.rename({ id: 'Task_1', name: 'Three' });
  expect(link.get().state).toBe('conflict');
  expect(await link.write({ auto: true, encode: () => study.toYaml() })).toEqual({ kind: 'conflict', news: false });
  expect(file.writes).toEqual([]);

  const asked = link.write({ auto: false, encode: () => study.toYaml() });
  await land();
  expect(await asked).toEqual({ kind: 'saved' });
  expect([link.get().state, file.writes.length]).toEqual(['clean', 1]);
});
