/**
 * The link between the open study and one file on disk: which file, how the file stands to the canvas, and what the
 * study took from the file it was opened from. An editor has one (`Editor.link`).
 *
 * Whether the file is behind the canvas is read off the study's revision (the file holds `savedRevision`), so nothing
 * counts edits beside the study. The link's one write is `set`, which tells who listens.
 *
 * What the page keeps of the link for its next load says how the file stands to one copy of the study, the one this
 * browser keeps (`app/diagram/draft.ts`). So it is kept with that copy (`keep`, which auto-save calls), and picked back up
 * with that copy and no other (`restore`).
 */
import type { Study } from '@canvas/index.ts';
import type { ExportFormat, ExportFormatId } from '@modeler/app/diagram/formats';
import type { PrintSize } from '@modeler/app/export/printSize';

export type LinkState =
  /** The file on disk matches the canvas. */
  | 'clean'
  /** Edited since the last write. */
  | 'dirty'
  | 'saving'
  /** Something else wrote the file; auto-save stands down until the user saves explicitly. */
  | 'conflict'
  /** Link restored from an earlier session: writing needs the user to re-grant permission. */
  | 'blocked'
  | 'error';

export type LinkedFile = {
  handle: FileSystemFileHandle;
  name: string;
  /** How to encode the diagram when writing back, taken from the extension it was opened as. */
  format: ExportFormat;
  /** The file's `lastModified` as of our last read or write; `0` until the first write lands. */
  seenModified: number;
};

/**
 * The file the canvas came from when the browser handed over no handle to write it with (Firefox's and Safari's file
 * input, a drop without one): its name and format, so a save still writes that file's name in that file's format,
 * as a download or the picker's suggestion. A link supersedes it, and the next open or New forgets it.
 */
export type OpenedFile = { name: string; format: ExportFormat };

/** The link as a view reads it. */
export type LinkSnapshot = {
  file: LinkedFile | null;
  state: LinkState;
  /** Set alongside `error` and `conflict`, for the file card in the nav bar. */
  message?: string;
  /** The file the canvas came from when no handle came with it; never set alongside `file`. */
  opened?: OpenedFile;
};

/** What stands between the canvas and its file beyond an edit not written yet: a write under way, or why none goes through. */
type Standing = { state: 'saving' | 'conflict' | 'blocked' | 'error'; message?: string };

/** What the link holds. Every field is written through {@link FileLink.set}. */
export type Held = {
  file: LinkedFile | null;
  opened?: OpenedFile;
  standing?: Standing;
  /**
   * The study's revision the file holds: the one last written into it, or read from it. None while the canvas is
   * ahead of the file by edits no revision of this page counts (a draft the page restored after a reload).
   */
  savedRevision?: number;
  /** The study's revision at its last trail stamp (`app/provenance/trail.ts`): an edit since is what the next save stamps. */
  stampedRevision: number;
  /** The size on paper of the TIFF the study was opened from, so a save writes it back at that size. */
  printSize?: PrintSize;
};

/** The link as the page keeps it for its next load: how the file stood to the copy of the study kept with it. */
export type StoredLink = {
  handle: FileSystemFileHandle;
  formatId: ExportFormatId;
  seenModified: number;
  /** Whether that copy was ahead of the file. */
  dirty: boolean;
  /** The copy it speaks of, by its digest (`copyDigest`). */
  copy: string;
};

/** Where a link is kept across loads of the page: IndexedDB in a browser (`handleStore.ts`). */
export interface LinkStore {
  read(): Promise<StoredLink | undefined>;
  /** False when it could not be kept: a handle nothing can store (the file `studyflow ui` serves). */
  write(link: StoredLink): Promise<boolean>;
  forget(): Promise<void>;
}

/** How a write into the linked file went. */
export type WriteOutcome =
  | { kind: 'saved' }
  /** The link was let go before the write's turn came. */
  | { kind: 'unlinked' }
  /** The browser does not let this page write the file (yet). */
  | { kind: 'blocked' }
  /** The file changed underneath, so auto-save stood down; `news` when the link did not say so already. */
  | { kind: 'conflict'; news: boolean }
  | { kind: 'failed'; message: string; error: unknown };

const NO_LINK: LinkSnapshot = { file: null, state: 'clean' };

export const changedElsewhere = (name: string): string =>
  `${name} changed on disk since this browser last wrote it. Saving replaces what is there now.`;

export async function ensureWritePermission(
  handle: FileSystemFileHandle,
  { request }: { request: boolean },
): Promise<PermissionState> {
  const descriptor: FileSystemHandlePermissionDescriptor = { mode: 'readwrite' };
  // No `queryPermission` means no permission layer to satisfy, as in a test double.
  const current = (await handle.queryPermission?.(descriptor)) ?? 'granted';
  if (current === 'granted' || !request) return current;
  return (await handle.requestPermission?.(descriptor)) ?? 'denied';
}

/**
 * Whether the file moved under us since we last read or wrote it. The one rule that decides whether auto-save stands
 * down, and whether a version written elsewhere comes in for review.
 */
export function changedOnDisk(file: Pick<LinkedFile, 'seenModified'>, onDisk?: File): boolean {
  // Before the first write there is no known timestamp to compare against; nothing is a conflict.
  if (file.seenModified === 0 || !onDisk) return false;
  return onDisk.lastModified !== file.seenModified;
}

/** Unreadable now: let a later write produce the real error rather than guessing at one here. */
export const readFile = (handle: FileSystemFileHandle): Promise<File | undefined> =>
  handle.getFile().catch(() => undefined);

/** Overwrite the file with `payload`, and report its new `lastModified`. */
export async function writeToFile(handle: FileSystemFileHandle, payload: BlobPart): Promise<number> {
  const writable = await handle.createWritable();
  try {
    await writable.write(payload);
  } catch (err) {
    // Without the abort the file stays locked by a writable nobody holds a reference to.
    await writable.abort?.().catch(() => {});
    throw err;
  }
  await writable.close();
  return (await handle.getFile()).lastModified;
}

export class FileLink {
  private readonly study: Pick<Study, 'revision' | 'on'>;
  private readonly store: LinkStore;
  private held: Held;
  private snapshot: LinkSnapshot = NO_LINK;
  private readonly listeners = new Set<() => void>();
  /** What the store holds, as far as this link wrote it. */
  private kept?: StoredLink;
  /** The store's writes, one after another, so the last one made is the one that stands. */
  private keeping: Promise<unknown> = Promise.resolve();
  /** One write into the file at a time: two writables open on one handle throw, and a write reads the link as the one before it left it. */
  private writing: Promise<unknown> = Promise.resolve();
  private readonly stopHearing: () => void;

  constructor(study: Pick<Study, 'revision' | 'on'>, store: LinkStore) {
    this.study = study;
    this.store = store;
    this.held = { file: null, stampedRevision: study.revision };
    // An edit is what makes the file fall behind: the state is read again whenever the study changes.
    this.stopHearing = study.on('change', () => this.refresh());
  }

  /** The link as views read it. Its identity changes only when what it says changes, which `useSyncExternalStore` requires. */
  readonly get = (): LinkSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Whether the canvas is ahead of the file: the study changed since the revision the file holds. */
  get dirty(): boolean {
    return this.study.revision !== this.held.savedRevision;
  }

  get stampedRevision(): number {
    return this.held.stampedRevision;
  }

  get printSize(): PrintSize | undefined {
    return this.held.printSize;
  }

  /** The link's one write: what `patch` names changes, and who listens is told. */
  set(patch: Partial<Held>): void {
    this.held = { ...this.held, ...patch };
    this.refresh();
  }

  /** Let the file go: the study is in no file, and none is picked back up after a reload. */
  unlink(): void {
    this.set({ file: null, opened: undefined, standing: undefined });
    // Said to the store whatever this link kept there: a link an earlier load of the page left is not this study's file.
    this.kept = undefined;
    this.keeping = this.keeping.then(() => this.store.forget()).catch(() => {});
  }

  /**
   * Keep the link for the next load of the page, as the file stands to the copy of the study this browser is about to
   * keep with it: `digest` names that copy, taken of the study at `revision`. Resolves once it is kept, so the copy
   * can be written after it.
   *
   * A study in no file keeps no link. Nor does a copy older than the file, taken before a write that carried a later
   * revision: the copy after it says how the file stands.
   */
  keep({ digest, revision }: { digest: string; revision: number }): Promise<void> {
    const { file, savedRevision } = this.held;
    const behind = savedRevision !== undefined && revision < savedRevision;
    const next: StoredLink | undefined = file && !behind
      ? { handle: file.handle, formatId: file.format.id, seenModified: file.seenModified, dirty: revision !== savedRevision, copy: digest }
      : undefined;
    const kept = this.kept;
    if (next?.handle !== kept?.handle || next?.formatId !== kept?.formatId || next?.seenModified !== kept?.seenModified
      || next?.dirty !== kept?.dirty || next?.copy !== kept?.copy) {
      this.kept = next;
      this.keeping = this.keeping
        // A handle the store cannot keep is not remembered, nor is an earlier link left to stand in for it.
        .then(async () => { if (!next || !(await this.store.write(next))) await this.store.forget(); })
        .catch(() => {});
    }
    return this.keeping.then(() => undefined);
  }

  /**
   * The study was read again in place, which moved its revision on from `before` with no edit (a plugin turned on):
   * what the link holds of the revision before moves with it.
   */
  carry(before: number): void {
    const now = this.study.revision;
    this.set({
      ...(this.held.savedRevision === before ? { savedRevision: now } : {}),
      ...(this.held.stampedRevision === before ? { stampedRevision: now } : {}),
    });
  }

  /**
   * The file now holds the version written at `seenModified` by something else (`app/review/`): the canvas holds it too
   * once taken (`inSync`), else the canvas is ahead of the file and the next save writes it back.
   */
  diskVersion(seenModified: number, { inSync }: { inSync: boolean }): void {
    const { file } = this.held;
    if (!file) return;
    this.set({ file: { ...file, seenModified }, savedRevision: inSync ? this.study.revision : undefined, standing: undefined });
  }

  /**
   * Write the study into the linked file, one write at a time. `auto` is auto-save's write-through: it never asks for
   * permission, and stands down when the file changed underneath. `prepare` runs once the write may go ahead, before
   * the bytes are taken (a save's stamp on the study); `encode` gives the study's bytes as it stands then.
   */
  write(how: { auto: boolean; prepare?: (file: LinkedFile) => void; encode: (file: LinkedFile) => Promise<BlobPart> | BlobPart }): Promise<WriteOutcome> {
    const run = this.writing.then(() => this.writeNow(how));
    this.writing = run.catch(() => {});
    return run;
  }

  private async writeNow({ auto, prepare, encode }: Parameters<FileLink['write']>[0]): Promise<WriteOutcome> {
    const { file } = this.held;
    if (!file) return { kind: 'unlinked' };
    const still = (): LinkedFile | undefined => (this.held.file?.handle === file.handle ? this.held.file : undefined);

    // Only an explicit save may ask: `requestPermission` outside a gesture is denied without a prompt.
    if ((await ensureWritePermission(file.handle, { request: !auto })) !== 'granted') {
      if (still()) this.set({ standing: { state: 'blocked' } });
      return { kind: 'blocked' };
    }
    if (auto && changedOnDisk(file, await readFile(file.handle))) {
      const news = this.held.standing?.state !== 'conflict';
      if (still()) this.set({ standing: { state: 'conflict', message: changedElsewhere(file.name) } });
      return { kind: 'conflict', news };
    }
    // Let go, or linked to another file, while this write waited or asked: nothing of that file's is this write's to say.
    if (!still()) return { kind: 'unlinked' };
    try {
      prepare?.(file);
      // The revision these bytes are of, held by this write alone: an edit that lands while the write is under way
      // is one it did not take, however many writes wait behind it.
      const revision = this.study.revision;
      this.set({ standing: { state: 'saving' } });
      const seenModified = await writeToFile(file.handle, await encode(file));
      const now = still();
      if (now) this.set({ file: { ...now, seenModified }, savedRevision: revision, standing: undefined });
      return { kind: 'saved' };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (still()) this.set({ standing: { state: 'error', message } });
      return { kind: 'failed', message, error };
    }
  }

  /**
   * Pick the link back up after a reload, without touching the study on the canvas, which the page restored from the
   * copy in this browser: `copy` is that copy's digest. `formatOf` gives the format a stored id names. Answers the
   * file it linked.
   *
   * The link kept says how the file stood to one copy. With another copy on the canvas (the page was loaded again
   * between the two being kept, or another page wrote one) how the file stands to it is not known, and the link is
   * let go: picked up, it would call an older study saved, for its next edit to write over the file.
   *
   * Permission resets to `prompt` on every fresh load unless the app is installed, so the usual outcome is a
   * `blocked` link the user reconnects with one click. A file that changed underneath is a conflict. Else the file
   * stands to the canvas as it did when the copy was kept: in step, or behind it.
   */
  async restore(formatOf: (id: ExportFormatId) => ExportFormat | undefined, copy: string | undefined): Promise<LinkedFile | undefined> {
    // The study as the page restored it: an edit made while the link is read is one the file does not hold.
    const restored = this.study.revision;
    const stored = await this.store.read();
    if (!stored?.handle) return undefined;
    if (copy === undefined || stored.copy !== copy) {
      await this.store.forget();
      return undefined;
    }
    const format = formatOf(stored.formatId);
    const permission = format ? await ensureWritePermission(stored.handle, { request: false }) : 'denied';
    const onDisk = permission === 'granted' ? await readFile(stored.handle) : undefined;
    if (!format || permission === 'denied' || (permission === 'granted' && !onDisk)) {
      await this.store.forget();
      return undefined;
    }
    const file: LinkedFile = { handle: stored.handle, name: stored.handle.name, format, seenModified: stored.seenModified };
    const standing: Standing | undefined = permission !== 'granted' ? { state: 'blocked' }
      : changedOnDisk(file, onDisk) ? { state: 'conflict', message: changedElsewhere(file.name) } : undefined;
    this.kept = stored;
    this.set({ file, opened: undefined, standing, savedRevision: stored.dirty ? undefined : restored });
    return file;
  }

  /** Ask again for permission to write a link restored without it; false when it is not given. Must run inside a click, or the browser says no. */
  async reconnect(): Promise<boolean> {
    const { file } = this.held;
    if (!file) return false;
    if ((await ensureWritePermission(file.handle, { request: true })) !== 'granted') return false;
    const moved = changedOnDisk(file, await readFile(file.handle));
    this.set({ standing: moved ? { state: 'conflict', message: changedElsewhere(file.name) } : undefined });
    return true;
  }

  /** Stop following the study. */
  dispose(): void {
    this.stopHearing();
    this.listeners.clear();
  }

  /** Read the snapshot again from what is held and the study's revision, and tell who listens when it changed. */
  private refresh(): void {
    const { file, opened, standing } = this.held;
    // In no file there is nothing to be behind.
    const state: LinkState = !file ? 'clean' : standing?.state ?? (this.dirty ? 'dirty' : 'clean');
    const message = file ? standing?.message : undefined;
    const said = this.snapshot;
    if (said.file !== (file ?? null) || said.state !== state || said.message !== message || said.opened !== opened) {
      this.snapshot = { file, state, ...(message ? { message } : {}), ...(opened ? { opened } : {}) };
      for (const listener of [...this.listeners]) listener();
    }
  }
}
