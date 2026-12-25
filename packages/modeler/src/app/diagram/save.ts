/** The first pick is the permission, and every write after it is silent; with no picker, saving falls back to a download. */
import { notify } from '@modeler/app/noticeStore';
import { pickSaveTarget, supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { changedElsewhere, writeToFile } from '@modeler/app/diagram/link';
import { exportDiagramName } from '@modeler/app/diagram/name';
import { rememberRecentFile } from '@modeler/app/diagram/recentFiles';
import { encodeDiagram, exportDiagram, leavesPastedImagesOut, sayPastedImagesLeftOut, stampProvenance } from '@modeler/app/export/commands';
import type { PrintSize } from '@modeler/app/export/printSize';
import {
  autoSavable,
  carriesDiagram,
  exportFilename,
  getExportFormat,
  type ExportFormat,
  type ExportFormatId,
} from '@modeler/app/diagram/formats';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

export type SaveOptions = {
  /** Always opens the picker, then links whatever the user chose, as the Save dialog does. */
  saveAs?: boolean;
  /** Defaults to `defaultSaveFormat`. */
  format?: ExportFormatId;
  /** The auto-save write-through: never prompts, never opens a picker, gives up quietly. */
  auto?: boolean;
  /** For a TIFF: the size on paper the Save dialog asked for. */
  print?: PrintSize;
};

export type SaveOutcome =
  /** Written into the linked file. */
  | 'saved'
  /** No picker in this browser, so it went to the downloads folder instead. */
  | 'downloaded'
  /** Nothing was written: cancelled, not permitted, or standing down from a conflict. */
  | 'skipped';

function reportWriteFailure(name: string, err: unknown): void {
  console.error(`Could not write ${name}.`, err);
  notify('error', t('Could not write {name}: {reason}', { name, reason: err instanceof Error ? err.message : String(err) }));
}

export async function saveDiagram(modeler: Editor, { saveAs, format, auto = false, print }: SaveOptions = {}): Promise<SaveOutcome> {
  if (saveAs || !modeler.link.get().file) {
    // Auto-save never opens a picker: a dialog nobody asked for is worse than not saving.
    if (auto) return 'skipped';
    return saveToNewFile(modeler, format ? getExportFormat(format) : defaultSaveFormat(modeler), print);
  }

  return saveInPlace(modeler, auto, print);
}

export function defaultSaveFormat(modeler: Editor): ExportFormat {
  const { file, opened } = modeler.link.get();
  return file?.format ?? opened?.format ?? getExportFormat('studyflow');
}

/** The opened file's own name when it is that format, so it lands as that same file. */
export function saveFilename(modeler: Editor, diagramName: string, format: ExportFormat): string {
  const { opened } = modeler.link.get();
  return opened?.format.id === format.id ? opened.name : exportFilename(diagramName, format);
}

async function saveToNewFile(modeler: Editor, format: ExportFormat, print?: PrintSize): Promise<SaveOutcome> {
  const filename = saveFilename(modeler, exportDiagramName(modeler), format);

  // No picker in this browser: the downloads folder is the only place a page may put a file.
  if (!supportsFileSystemAccess()) {
    const { link } = modeler;
    const savedRevision = await exportDiagram(modeler, format.id, { filename, print });
    // A linked file (`studyflow ui` serves one) still lacks what was downloaded.
    if (carriesDiagram(format) && !leavesPastedImagesOut(modeler, format) && !link.get().file) link.set({ savedRevision });
    return 'downloaded';
  }

  const handle = await pickSaveTarget(filename, format);
  if (!handle) return 'skipped';

  // A derived document is written once and let go; only a format that reads back is worth linking.
  if (!carriesDiagram(format)) return writeOnce(modeler, handle, format, print);

  // The file holds nothing of the study until the write below lands.
  modeler.link.set({ file: { handle, name: handle.name, format, seenModified: 0 }, opened: undefined, standing: undefined, savedRevision: undefined });
  // A linked file is one the New Study dialog offers again.
  void rememberRecentFile(handle);
  return saveInPlace(modeler, false, print);
}

/** Written where the user asked, then forgotten. Edits do not follow it. */
async function writeOnce(
  modeler: Editor,
  handle: FileSystemFileHandle,
  format: ExportFormat,
  print?: PrintSize,
): Promise<SaveOutcome> {
  try {
    sayPastedImagesLeftOut(modeler, format);
    await writeToFile(handle, await encodeDiagram(modeler, format, { print }));
    return 'saved';
  } catch (err) {
    // Not the link's error: a different file may be linked, and this is not it.
    reportWriteFailure(handle.name, err);
    return 'skipped';
  }
}

async function saveInPlace(modeler: Editor, auto: boolean, print?: PrintSize): Promise<SaveOutcome> {
  const { link } = modeler;
  const linked = link.get().file;
  if (!linked) return 'skipped';
  // An image waits for a save the user asks for; the nav bar shows unsaved edits until then.
  if (auto && !autoSavable(linked.format)) return 'skipped';

  const outcome = await link.write({
    auto,
    // Auto-save leaves no stamp, or the trail would be a keystroke log; the stamp is an edit this write carries.
    prepare: auto ? undefined : (file) => {
      stampProvenance(modeler, file.format);
      sayPastedImagesLeftOut(modeler, file.format);
    },
    encode: (file) => encodeDiagram(modeler, file.format, { print }),
  });

  switch (outcome.kind) {
    case 'saved':
      return 'saved';
    case 'blocked':
      if (!auto) notify('error', t('The browser did not grant permission to write {name}. Use "Save As..." to choose the file again.', { name: linked.name }));
      return 'skipped';
    case 'conflict':
      // Said once while it stands, not on every tick of a debounced auto-save.
      if (outcome.news) notify('warning', changedElsewhere(linked.name));
      return 'skipped';
    case 'failed':
      reportWriteFailure(linked.name, outcome.error);
      return 'skipped';
    default:
      return 'skipped';
  }
}

/** Behind ⌘S, the palette's Save and the file card; `false` when the canvas came from no file, so the caller opens the dialog. */
export async function saveLinkedFile(modeler: Editor): Promise<boolean> {
  const { file, state, opened } = modeler.link.get();
  if (!file) {
    if (!opened) return false;
    await saveDiagram(modeler);
    return true;
  }
  // Permission has to be re-granted from inside the gesture; `saveDiagram` alone cannot ask.
  if (state === 'blocked' && !(await modeler.link.reconnect())) {
    notify('error', t('The browser did not grant permission to write {name}. Save it somewhere new instead.', { name: file.name }));
    return true;
  }
  await saveDiagram(modeler);
  return true;
}
