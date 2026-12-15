/** A picked file is kept by its handle in this browser; one `studyflow ui` opened is kept by its server (`packages/desktop/recent.ts`). */
import { MAX_RECENT, RECENT_FILES_LIST, type ServedRecent } from '@core/served';
import { cell } from '@modeler/app/cell';
import { withHandleStore } from '@modeler/app/diagram/handleStore';
import { servedUrl } from '@modeler/app/diagram/servedFile';

export type RecentFile = {
  name: string;
  /** When it was last linked: opened, saved under its name, or picked back up after a reload. */
  openedAt: number;
} & ({ handle: FileSystemFileHandle } | { url: string });

type KeptHandle = { handle: FileSystemFileHandle; openedAt: number };

const RECENTS_KEY = 'recent-diagrams';

/** A change rewrites the whole list, so changes and reads queue. */
const last = cell<Promise<unknown>>(Promise.resolve());
function queued<T>(work: () => Promise<T>): Promise<T> {
  const run = last.get().then(work);
  last.set(run.catch(() => {}));
  return run;
}

const read = async (): Promise<KeptHandle[]> =>
  (await withHandleStore<KeptHandle[]>('readonly', (store) => store.get(RECENTS_KEY))) ?? [];

/** A list holding a handle the store cannot keep is not written, and the one before it stands. */
const write = (files: KeptHandle[]) => withHandleStore('readwrite', (store) => store.put(files, RECENTS_KEY));

/** Two handles on one file are different objects, so the browser is asked; a handle that cannot say is another file's. */
async function sameFile(a: FileSystemFileHandle, b: FileSystemFileHandle): Promise<boolean> {
  try {
    return await a.isSameEntry(b);
  } catch {
    return false;
  }
}

async function others(handle: FileSystemFileHandle): Promise<KeptHandle[]> {
  const kept: KeptHandle[] = [];
  for (const recent of await read()) {
    if (!(await sameFile(handle, recent.handle))) kept.push(recent);
  }
  return kept;
}

const servedList = (): URL => new URL(RECENT_FILES_LIST, document.baseURI);

/** Read once per page and kept up here; undefined where no server keeps one (the web app). */
const served = cell<Promise<ServedRecent[] | undefined> | undefined>(undefined);
function servedFiles(): Promise<ServedRecent[] | undefined> {
  const read = served.get() ?? fetch(servedList(), { cache: 'no-store' })
    .then(async (response) => (response.ok && response.headers.get('content-type')?.includes('json') ? await response.json() as ServedRecent[] : undefined))
    .catch(() => undefined);
  served.set(read);
  return read;
}

export function recentFiles(): Promise<RecentFile[]> {
  return queued(async () => {
    const kept = (await read()).map((file) => ({ ...file, name: file.handle.name }));
    return [...kept, ...(await servedFiles() ?? [])].sort((a, b) => b.openedAt - a.openedAt).slice(0, MAX_RECENT);
  });
}

export function rememberRecentFile(handle: FileSystemFileHandle): Promise<void> {
  const url = servedUrl(handle);
  return queued(async () => {
    if (!url) {
      await write([{ handle, openedAt: Date.now() }, ...(await others(handle))].slice(0, MAX_RECENT));
      return;
    }
    void fetch(url, { method: 'POST' }).catch(() => {});
    const listed = await servedFiles();
    served.set(Promise.resolve(listed?.map((file) => (file.url === url ? { ...file, openedAt: Date.now() } : file))));
  });
}

/** The server leaves a missing file out by itself next time. */
export function forgetRecentFile(file: RecentFile): Promise<void> {
  return queued(async () => {
    if ('handle' in file) await write(await others(file.handle));
    else served.set(Promise.resolve((await servedFiles())?.filter((other) => other.url !== file.url)));
  });
}

export function forgetRecentFiles(): Promise<void> {
  return queued(async () => {
    await withHandleStore('readwrite', (store) => store.delete(RECENTS_KEY));
    if (!(await servedFiles())) return;
    void fetch(servedList(), { method: 'DELETE' }).catch(() => {});
    served.set(Promise.resolve([]));
  });
}
