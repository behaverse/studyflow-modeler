/** Chromium only: elsewhere each entry point reports no picker, and the caller falls back to `<input type=file>` and a download. */
import { formatAccept, openableAccept, type ExportFormat } from '@modeler/app/diagram/formats';
import { t } from '@modeler/app/i18n';

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined'
    && typeof window.showOpenFilePicker === 'function'
    && typeof window.showSaveFilePicker === 'function'
    // The pickers are blocked in a cross-origin frame, where they reject rather than open.
    && window.self === window.top;
}

/** The user closing the picker is not a failure; it just yields nothing. */
function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

export type PickAccept = {
  accept: Record<string, string[]>;
  description?: string;
  /** Stable across picks so Chrome reopens in the directory the user last used. */
  id?: string;
};

/** Callers gate on `supportsFileSystemAccess` first, so `undefined` back means the user cancelled. */
export async function pickFileToOpen(
  accept: PickAccept,
  mode: 'read' | 'readwrite',
): Promise<FileSystemFileHandle | undefined> {
  try {
    const [handle] = await window.showOpenFilePicker!({
      multiple: false,
      // Asking for write here is what buys silent saves later; asking afterwards costs a prompt.
      mode,
      id: accept.id,
      types: [{ description: accept.description, accept: accept.accept }],
    });
    return handle;
  } catch (err) {
    if (isAbort(err)) return undefined;
    throw err;
  }
}

export async function pickSaveTarget(
  suggestedName: string,
  format: ExportFormat,
): Promise<FileSystemFileHandle | undefined> {
  try {
    return await window.showSaveFilePicker!({
      suggestedName,
      id: 'studyflow-diagram',
      types: [{ description: format.label, accept: formatAccept(format) }],
    });
  } catch (err) {
    if (isAbort(err)) return undefined;
    throw err;
  }
}

export function diagramOpenAccept(): PickAccept {
  return { accept: openableAccept(), description: t('Studyflow diagram'), id: 'studyflow-diagram' };
}
