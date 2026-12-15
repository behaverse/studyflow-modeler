/** Whether the file is behind is read off the study's revision (`savedRevision`), so nothing counts edits beside the study. */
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
  /** Taken from the extension it was opened as. */
  format: ExportFormat;
  /** The file's `lastModified` at the last read or write; `0` until the first write lands. */
  seenModified: number;
};

/** A file opened without a handle (Firefox's or Safari's input, a drop): a save still uses its name and format. */
export type OpenedFile = { name: string; format: ExportFormat };

export type LinkSnapshot = {
  file: LinkedFile | null;
  state: LinkState;
  /** Set alongside `error` and `conflict`, for the file card in the nav bar. */
  message?: string;
  /** Never set alongside `file`. */
  opened?: OpenedFile;
};

/** What stands between canvas and file beyond an unwritten edit. */
type Standing = { state: 'saving' | 'conflict' | 'blocked' | 'error'; message?: string };

/** Written only through {@link FileLink.set}. */
export type Held = {
  file: LinkedFile | null;
  opened?: OpenedFile;
  standing?: Standing;
  /** The revision the file holds; none when the canvas is ahead by edits this page never counted (a restored draft). */
  savedRevision?: number;
  /** At the last trail stamp (`app/provenance/trail.ts`); an edit since is what the next save stamps. */
  stampedRevision: number;
  /** The TIFF's size on paper, so a save writes it back at that size. */
  printSize?: PrintSize;
};

/** How the file stood to the browser's copy of the study kept with it. */
export type StoredLink = {
  handle: FileSystemFileHandle;
  formatId: ExportFormatId;
  seenModified: number;
  /** Whether that copy was ahead of the file. */
  dirty: boolean;
  /** The copy it speaks of, by its digest (`copyDigest`). */
  copy: string;
};

/** IndexedDB in a browser (`handleStore.ts`). */
export interface LinkStore {
  read(): Promise<StoredLink | undefined>;
  /** False when it could not be kept: a handle nothing can store (the file `studyflow ui` serves). */
  write(link: StoredLink): Promise<boolean>;
  forget(): Promise<void>;
}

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

/** The one rule for whether auto-save stands down and a version written elsewhere comes in for review. */
export function changedOnDisk(file: Pick<LinkedFile, 'seenModified'>, onDisk?: File): boolean {
  // Before the first write there is no known timestamp to compare against; nothing is a conflict.
  if (file.seenModified === 0 || !onDisk) return false;
  return onDisk.lastModified !== file.seenModified;
}

/** Unreadable now: let a later write produce the real error rather than guessing at one here. */
export const readFile = (handle: FileSystemFileHandle): Promise<File | undefined> =>
  handle.getFile().catch(() => undefined);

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
  /** Store writes run in order, so the last one made stands. */
  private keeping: Promise<unknown> = Promise.resolve();
  /** One write at a time: two writables on one handle throw, and each write reads the link as the last left it. */
  private writing: Promise<unknown> = Promise.resolve();
  private readonly stopHearing: () => void;

  constructor(study: Pick<Study, 'revision' | 'on'>, store: LinkStore) {
    this.study = study;
    this.store = store;
    this.held = { file: null, stampedRevision: study.revision };
    this.stopHearing = study.on('change', () => this.refresh());
  }

  /** Its identity changes only when what it says changes, as `useSyncExternalStore` requires. */
  readonly get = (): LinkSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get dirty(): boolean {
    return this.study.revision !== this.held.savedRevision;
  }

  get stampedRevision(): number {
    return this.held.stampedRevision;
  }

  get printSize(): PrintSize | undefined {
    return this.held.printSize;
  }

  set(patch: Partial<Held>): void {
    this.held = { ...this.held, ...patch };
    this.refresh();
  }

  /** Also forgets what an earlier load kept: that link is not this study's file. */
  unlink(): void {
    this.set({ file: null, opened: undefined, standing: undefined });
    this.kept = undefined;
    this.keeping = this.keeping.then(() => this.store.forget()).catch(() => {});
  }

  /** Resolves once kept, so the copy (`digest`, at `revision`) is written after; a copy older than the file's revision keeps no link. */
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

  /** The study was read again in place (a plugin turned on), moving its revision with no edit; the link's revisions follow. */
  carry(before: number): void {
    const now = this.study.revision;
    this.set({
      ...(this.held.savedRevision === before ? { savedRevision: now } : {}),
      ...(this.held.stampedRevision === before ? { stampedRevision: now } : {}),
    });
  }

  /** The file holds a version written elsewhere (`app/review/`); unless the canvas took it (`inSync`), the next save writes the canvas's back. */
  diskVersion(seenModified: number, { inSync }: { inSync: boolean }): void {
    const { file } = this.held;
    if (!file) return;
    this.set({ file: { ...file, seenModified }, savedRevision: inSync ? this.study.revision : undefined, standing: undefined });
  }

  /** `auto` never asks for permission and stands down on a conflict; `prepare` runs once the write may go ahead, before `encode`. */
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
    // Let go or relinked while this write waited: nothing of that file's is this write's to say.
    if (!still()) return { kind: 'unlinked' };
    try {
      prepare?.(file);
      // Taken before the write: an edit landing during it is one these bytes do not hold.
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

  /** Only with the copy `copy` names, or it would call an older study saved; permission resets per load, so it is usually `blocked`. */
  async restore(formatOf: (id: ExportFormatId) => ExportFormat | undefined, copy: string | undefined): Promise<LinkedFile | undefined> {
    // An edit made while the link is read is one the file does not hold.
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

  /** Must run inside a click, or the browser says no; false when permission is not given. */
  async reconnect(): Promise<boolean> {
    const { file } = this.held;
    if (!file) return false;
    if ((await ensureWritePermission(file.handle, { request: true })) !== 'granted') return false;
    const moved = changedOnDisk(file, await readFile(file.handle));
    this.set({ standing: moved ? { state: 'conflict', message: changedElsewhere(file.name) } : undefined });
    return true;
  }

  dispose(): void {
    this.stopHearing();
    this.listeners.clear();
  }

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
