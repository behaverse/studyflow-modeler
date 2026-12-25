import { expect, test } from '@playwright/test';

import { Study } from '@canvas/index.ts';
import { STORAGE_KEYS } from '@core/storage';
import { clearAutosavedDiagram, loadAutosavedDiagram, saveAutosavedDiagram } from '@modeler/app/diagram/draft';
import type { ExportFormat } from '@modeler/app/diagram/formats';
import { FileLink, type LinkStore, type StoredLink } from '@modeler/app/diagram/link';
import { freshMetamodel } from './schemas';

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
  expect(store.kept).toMatchObject({ copy: 'two', seenModified: 1000 });

  // A copy taken before a write is older than the file, so no link goes with it: the old link would call it saved.
  study.rename({ id: 'Task_1', name: 'Three' });
  const saved = link.write({ auto: true, encode: () => study.toYaml() });
  await land();
  expect(await saved).toEqual({ kind: 'saved' });
  await link.keep({ digest: 'two, late', revision: two });
  expect(store.kept).toBeUndefined();
  // The copy of the revision the file holds is in step with it, as the write left the file.
  await link.keep({ digest: 'three', revision: study.revision });
  expect(store.kept).toMatchObject({ copy: 'three', seenModified: file.modified });

  // The page loaded again: the study comes back from a copy, and the link with it when it is the copy the link speaks of.
  const back = new FileLink(await Study.open(STUDY, { metamodel }), store);
  expect((await back.restore(() => YAML, 'three'))?.name).toBe(handle.name);
  expect(back.get().state).toBe('clean');
  // Another copy came back: the link is let go, for good.
  const stored = store.kept!;
  const other = new FileLink(await Study.open(STUDY, { metamodel }), store);
  expect(await other.restore(() => YAML, 'two')).toBeUndefined();
  expect([other.get().file, store.kept]).toEqual([null, undefined]);
  // The file itself is gone: the study is in none, so all of it counts as changed.
  handle.getFile = async () => { throw new Error('no such file'); };
  const alone = new FileLink(await Study.open(STUDY, { metamodel }), { ...memory(), read: async () => stored });
  expect(await alone.restore(() => YAML, 'three')).toBeUndefined();
  expect([alone.get().file, alone.dirty]).toEqual([null, true]);
});

test('a study in no file counts as changed from its first edit until a file holds it, and the link tells its listeners', async () => {
  const study = await Study.open(STUDY, { metamodel: freshMetamodel() });
  const link = new FileLink(study, memory());
  const heard: string[] = [];
  link.subscribe(() => { heard.push(link.get().state); });
  expect([link.dirty, link.get().state], 'only looked at').toEqual([false, 'clean']);
  study.rename({ id: 'Task_1', name: 'Two' });
  study.rename({ id: 'Task_1', name: 'Three' });
  expect(link.dirty).toBe(true);
  // A download holds it.
  link.set({ savedRevision: study.revision });
  expect(link.dirty).toBe(false);
  expect(heard).toEqual(['dirty', 'clean']);
});

test('the copy this browser keeps says whether it holds changes that are in no file, and one that does not say counts as changed', () => {
  const kept = new Map<string, string>();
  (globalThis as any).window = { localStorage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: unknown) => { kept.set(key, String(value)); },
    removeItem: (key: string) => { kept.delete(key); },
  } };
  try {
    for (const changed of [true, false]) {
      expect(saveAutosavedDiagram({ text: STUDY, changed })).toBe('ok');
      expect(loadAutosavedDiagram()).toEqual({ text: STUDY, changed });
    }
    kept.delete(STORAGE_KEYS.autosaveChanged);
    expect(loadAutosavedDiagram()).toEqual({ text: STUDY, changed: true });
    saveAutosavedDiagram({ text: STUDY, changed: false });
    clearAutosavedDiagram();
    expect([loadAutosavedDiagram(), kept.size]).toEqual([undefined, 0]);
  } finally {
    delete (globalThis as any).window;
  }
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
