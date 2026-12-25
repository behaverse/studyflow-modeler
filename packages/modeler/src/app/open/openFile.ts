/** Every way of opening comes to `openStudy`, so they cannot drift apart. */
import { useCallback, useRef, type ChangeEvent } from 'react';
import { parseStudy } from '@core/document';
import { notify } from '@modeler/app/noticeStore';
import { writePendingEdits } from '@modeler/app/diagram/autosave';
import { filenameStem } from '@modeler/app/diagram/file';
import { diagramOpenAccept, pickFileToOpen, supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { ensureWritePermission, readFile } from '@modeler/app/diagram/link';
import { forgetRecentFile, rememberRecentFile, type RecentFile } from '@modeler/app/diagram/recentFiles';
import { servedFileHandle } from '@modeler/app/diagram/servedFile';
import { importableFormatFor, importableFormats, openableExtensions, openers } from '@modeler/app/diagram/formats';
import type { Editor } from '@modeler/app/editor/port';
import { pastedImagesIn, printSizeOf, studyText } from '@modeler/app/open/decode';
import { mayReplaceStudy } from '@modeler/app/open/unsaved';
import { leavesPastedImagesOut } from '@modeler/app/export/commands';
import { t } from '@modeler/app/i18n';

const openInvalidMessage = (): string => t('Choose a {formats} file.', {
  formats: [
    ...importableFormats().map((format) => format.extension),
    ...openers().map((opener) => `${opener.label} ${opener.extension}`),
  ].join(', '),
});

const OPEN_FAILURE_MESSAGE = t('Could not open that file. Check it is a studyflow or BPMN diagram, then try again.');

const isOpenable = (filename: string): boolean =>
  openableExtensions().some((extension) => filename.toLowerCase().endsWith(extension));

/** A PNG or a TIFF carries its diagram in bytes; everything else this opens is text. */
const isBinaryDiagram = (filename: string): boolean => {
  const format = importableFormatFor(filename);
  return format?.mimeType === 'image/png' || format?.mimeType === 'image/tiff';
};

const contentOf = (file: File): Promise<string | ArrayBuffer> => (isBinaryDiagram(file.name) ? file.arrayBuffer() : file.text());

export type StudySource = {
  /** Says how the content reads and names a nameless study; '' for a new study. */
  filename: string;
  content: string | ArrayBuffer;
  /** Where it stays the study's file: a save writes it again, under its name. */
  file?: File;
  /** A pick or a drop can give one; the `<input>` never does. */
  handle?: FileSystemFileHandle;
};

/** Throws when it does not read; false when the person keeps the study they have. Both leave the canvas and its file as they were. */
export async function openStudy(modeler: Editor, { filename, content, file, handle }: StudySource): Promise<boolean> {
  const { link, study, canvas } = modeler;

  // Read first, before anything on the canvas is let go; what the reader could not place is said below, as
  // `studyflow validate` says it.
  const warnings: string[] = [];
  const { metamodel } = study.model;
  const read = () => parseStudy(studyText(metamodel, filename, content), metamodel, { onWarning: (message) => { warnings.push(message); } });
  let model = await read();

  // Edits under a version that awaits review come back with Discard alone, so it is settled first.
  const review = modeler.review.get();
  if (review?.overEdits) {
    notify('warning', t('Accept or discard the changes in {name} first. Your own changes are under them.', { name: review.file }));
    return false;
  }
  // Edits auto-save was about to write are not asked about, unless the file cannot take them.
  await writePendingEdits(modeler);
  // Written or not, a linked file whose format leaves out the pasted images lacks them.
  const linked = link.get().file;
  const unsaved = link.dirty || (!!linked && leavesPastedImagesOut(modeler, linked.format));
  if (unsaved && !(await mayReplaceStudy())) return false;
  // The file to open may be the one just written: it opens as it now stands.
  const now = handle && await readFile(handle);
  if (now && now.lastModified !== file?.lastModified) {
    file = now;
    content = await contentOf(now);
    warnings.length = 0;
    model = await read();
  }

  // Carried across, the old link would point auto-save at that file and overwrite it with an unrelated study.
  link.unlink();

  // The undo history starts over, and nothing is edited since the trail's last stamp.
  await study.load(model, pastedImagesIn(filename, content));
  link.set({ stampedRevision: study.revision });

  // Naming it after its file is the one edit that is part of opening.
  const { root } = study;
  if (filename && !root.name) study.set({ id: root.id, attribute: 'name', value: filenameStem(filename) });

  // A format with no encoder leaves the study in no file. All so far, naming included, is the file, so nothing is unsaved.
  const format = file ? importableFormatFor(file.name) : undefined;
  link.set({
    file: file && handle && format ? { handle, name: handle.name, format, seenModified: file.lastModified } : null,
    opened: file && !handle && format ? { name: file.name, format } : undefined,
    savedRevision: study.revision,
    printSize: printSizeOf(filename, content),
  });
  // A linked file is one the New Study dialog offers again.
  if (handle && format) void rememberRecentFile(handle);

  if (warnings.length > 0) notify('warning', [t('Reading {filename} raised warnings:', { filename }), ...warnings].join('\n'), { keep: true });
  canvas.zoom('fit');
  return true;
}

/** As `openStudy` answers; undefined when the file could not be opened, and a notice says why. */
export async function openDiagramFile(
  modeler: Editor,
  file: File,
  handle?: FileSystemFileHandle,
): Promise<boolean | undefined> {
  if (!isOpenable(file.name)) {
    notify('error', openInvalidMessage());
    return undefined;
  }
  try {
    return await openStudy(modeler, { filename: file.name, content: await contentOf(file), file, handle });
  } catch (err: any) {
    // The reader's first line; the rest (a parser's position, a snippet) is the console's.
    const reason = String(err?.message ?? '').split('\n')[0].trim();
    notify('error', reason ? t('Could not open {name}: {reason}', { name: file.name, reason }) : OPEN_FAILURE_MESSAGE);
    console.error(err);
    return undefined;
  }
}

/** The picker is the only way to a writable handle; else the hidden `<input>`, which stays mounted for the CLI and e2e specs. */
export function useDiagramPicker(modeler: Editor, onOpened: () => void) {
  const inputRef = useRef<HTMLInputElement>(null);

  const open = useCallback(() => {
    if (!supportsFileSystemAccess()) {
      inputRef.current?.click();
      return;
    }
    void (async () => {
      const handle = await pickFileToOpen(diagramOpenAccept(), 'readwrite');
      // No handle: the user closed the picker.
      if (handle && await openDiagramFile(modeler, await handle.getFile(), handle)) onOpened();
    })().catch((err) => {
      notify('error', err?.message || OPEN_FAILURE_MESSAGE);
      console.error(err);
    });
  }, [modeler, onOpened]);

  const onChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file && await openDiagramFile(modeler, file)) onOpened();
  };

  return {
    open,
    inputProps: {
      ref: inputRef,
      type: 'file' as const,
      accept: openableExtensions().join(','),
      'data-testid': 'open-file-input',
      className: 'hidden',
      onChange,
    },
  };
}

/** Must run inside a click: the browser asks again about a disk file from an earlier session. A missing file leaves the list. */
export async function openRecentFile(modeler: Editor, recent: RecentFile): Promise<boolean> {
  const handle = 'handle' in recent ? recent.handle : servedFileHandle(recent.url, recent.name);
  const permission = await ensureWritePermission(handle, { request: true }).catch(() => 'denied' as const);
  if (permission !== 'granted') {
    notify('error', t('The browser did not grant permission to open {name}.', { name: recent.name }));
    return false;
  }
  const file = await readFile(handle);
  if (!file) {
    await forgetRecentFile(recent);
    notify('error', t('{name} is no longer where it was.', { name: recent.name }));
    return false;
  }
  return await openDiagramFile(modeler, file, handle) ?? false;
}

export async function droppedHandle(item: DataTransferItem): Promise<FileSystemFileHandle | undefined> {
  const handle = await item.getAsFileSystemHandle?.().catch(() => null);
  return handle?.kind === 'file' ? (handle as FileSystemFileHandle) : undefined;
}
