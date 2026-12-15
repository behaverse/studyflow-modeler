/** A `FileSystemFileHandle` stand-in over the URL `studyflow ui` serves a file at, so Save writes back into it with a PUT. */
import { MODIFIED_HEADER } from '@core/served';

/** `undefined` unless the server writes the file back: it sends the modified time only for a file it serves from disk. */
export async function servedFile(response: Response, name: string): Promise<File | undefined> {
  const modified = response.headers.get(MODIFIED_HEADER);
  if (modified === null) return undefined;
  return new File([await response.blob()], name, { lastModified: Number(modified) });
}

async function failure(response: Response): Promise<Error> {
  return new Error(`${response.status} ${(await response.text()) || response.statusText}`);
}

const urls = new WeakMap<FileSystemFileHandle, string>();

export const servedUrl = (handle: FileSystemFileHandle): string | undefined => urls.get(handle);

export function servedFileHandle(url: string, name: string): FileSystemFileHandle {
  const getFile = async (): Promise<File> => {
    const response = await fetch(url, { cache: 'no-store' });
    const file = response.ok ? await servedFile(response, name) : undefined;
    if (!file) throw await failure(response);
    return file;
  };
  const createWritable = async () => {
    const parts: BlobPart[] = [];
    return {
      write: async (part: BlobPart) => { parts.push(part); },
      close: async () => {
        const response = await fetch(url, { method: 'PUT', body: new Blob(parts) });
        if (!response.ok) throw await failure(response);
      },
      abort: async () => { parts.length = 0; },
    };
  };
  // No `queryPermission`: the server is the permission, and `ensureWritePermission` reads its absence as granted.
  const handle = { kind: 'file', name, getFile, createWritable } as unknown as FileSystemFileHandle;
  urls.set(handle, url);
  return handle;
}
