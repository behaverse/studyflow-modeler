/**
 * Saving: write the diagram back into the file it came from, in place, with no download.
 *
 * The first pick is the permission; everything after it is silent. Where the browser has no
 * picker at all, saving degrades to the export download and the user places the file themselves.
 */
import { notify } from '@modeler/app/noticeStore';
import { pickSaveTarget, supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { changedElsewhere, writeToFile } from '@modeler/app/diagram/link';
import { exportDiagramName } from '@modeler/app/diagram/name';
import { rememberRecentFile } from '@modeler/app/diagram/recentFiles';
import { encodeDiagram, runExportDiagram, sayPastedImagesLeftOut, stampProvenance } from '@modeler/app/export/commands';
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

export type SaveDiagramCommand = {
  type: 'SaveDiagram';
  /** Always opens the picker, then links whatever the user chose. The Save dialog sends it. */
  saveAs?: boolean;
  /** The format to write. Defaults to the linked file's own format, then the opened file's, then studyflow. */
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

/** One place to say a write failed. */
function reportWriteFailure(name: string, err: unknown): void {
  console.error(`Could not write ${name}.`, err);
  notify('error', t('Could not write {name}: {reason}', { name, reason: err instanceof Error ? err.message : String(err) }));
}

export async function runSaveDiagram(modeler: Editor, command: SaveDiagramCommand): Promise<SaveOutcome> {
  if (command.saveAs || !modeler.link.get().file) {
    // Auto-save never opens a picker: a dialog nobody asked for is worse than not saving.
    if (command.auto) return 'skipped';
    return saveToNewFile(modeler, command.format ? getExportFormat(command.format) : defaultSaveFormat(modeler), command.print);
  }

  return saveInPlace(modeler, command.auto === true, command.print);
}

/** The format a save writes when none is asked for: the linked file's, then the opened file's, then studyflow. */
export function defaultSaveFormat(modeler: Editor): ExportFormat {
  const { file, opened } = modeler.link.get();
  return file?.format ?? opened?.format ?? getExportFormat('studyflow');
}

/** The name a new file in `format` takes: the opened file's own when it is that format, so it lands as that same file. */
export function saveFilename(modeler: Editor, diagramName: string, format: ExportFormat): string {
  const { opened } = modeler.link.get();
  return opened?.format.id === format.id ? opened.name : exportFilename(diagramName, format);
}

async function saveToNewFile(modeler: Editor, format: ExportFormat, print?: PrintSize): Promise<SaveOutcome> {
  const filename = saveFilename(modeler, exportDiagramName(modeler), format);

  // No picker in this browser: the downloads folder is the only place a page may put a file.
  if (!supportsFileSystemAccess()) {
    await runExportDiagram(modeler, { type: 'ExportDiagram', format: format.id, filename, print });
    return 'downloaded';
  }

  const handle = await pickSaveTarget(filename, format);
  if (!handle) return 'skipped';

  // A derived document is written once and let go; only a format we can read back is worth linking.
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

/** Write the study into its linked file (`FileLink.write`), and say what a person needs to know of how it went. */
async function saveInPlace(modeler: Editor, auto: boolean, print?: PrintSize): Promise<SaveOutcome> {
  const { link } = modeler;
  const linked = link.get().file;
  if (!linked) return 'skipped';
  // Rendering an image costs seconds, which is no way to spend a debounce tick; those files wait
  // for a save the user asked for, and the nav bar goes on saying there are unsaved edits until then.
  if (auto && !autoSavable(linked.format)) return 'skipped';

  const outcome = await link.write({
    auto,
    // Auto-save deliberately leaves no stamp. `stampTrailForExport` appends once per edit burst,
    // which at this cadence would turn the provenance trail into a keystroke log; an explicit
    // save, an export, or a publish is what records that a person changed this studyflow. The stamp is an edit, and
    // the write that follows carries it, so it does not read as unsaved after.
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

/**
 * The one save gesture behind ⌘S, the palette's Save, and the file card's buttons: write straight back
 * into the linked file, or, opened without a handle, as that file again. Reports `false` when the
 * canvas came from no file, so callers open the dialog instead.
 */
export async function saveLinkedFile(modeler: Editor): Promise<boolean> {
  const { file, state, opened } = modeler.link.get();
  if (!file) {
    if (!opened) return false;
    await runSaveDiagram(modeler, { type: 'SaveDiagram' });
    return true;
  }
  // Permission has to be re-granted from inside the gesture; `SaveDiagram` alone cannot ask.
  if (state === 'blocked' && !(await modeler.link.reconnect())) {
    notify('error', t('The browser did not grant permission to write {name}. Save it somewhere new instead.', { name: file.name }));
    return true;
  }
  await runSaveDiagram(modeler, { type: 'SaveDiagram' });
  return true;
}
