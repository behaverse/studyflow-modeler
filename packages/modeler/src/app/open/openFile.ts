/**
 * Opening a study, whatever it is opened from: a file picked, dropped, set on the hidden `<input>`, taken from the
 * recent ones or served by `studyflow ui`; a template; nothing at all, for a new study. Each comes to `openStudy`,
 * so they cannot drift apart.
 */
import { useCallback, useRef, type ChangeEvent } from 'react';
import { parseStudy } from '@core/document';
import { notify } from '@modeler/app/noticeStore';
import { filenameStem } from '@modeler/app/diagram/file';
import { diagramOpenAccept, pickFileToOpen, supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { ensureWritePermission, readFile } from '@modeler/app/diagram/link';
import { forgetRecentFile, rememberRecentFile, type RecentFile } from '@modeler/app/diagram/recentFiles';
import { servedFileHandle } from '@modeler/app/diagram/servedFile';
import { importableFormatFor, importableFormats, openableExtensions, openers } from '@modeler/app/diagram/formats';
import type { Editor } from '@modeler/app/editor/port';
import { pastedImagesIn, printSizeOf, studyText } from '@modeler/app/open/decode';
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

/** What to open. */
export type StudySource = {
  /** The file's name, which says how its content reads and names a study that names itself nothing; '' for a new study. */
  filename: string;
  content: string | ArrayBuffer;
  /** The file the content was read from, where it stays the study's file: a save writes it again, under its name. */
  file?: File;
  /** The handle that writes `file` back, where the browser gave one: a pick or a drop can, the `<input>` never does. */
  handle?: FileSystemFileHandle;
};

/** Put a study on the canvas in place of the one there. Throws, with the canvas and its file as they were, when it does not read. */
export async function openStudy(modeler: Editor, { filename, content, file, handle }: StudySource): Promise<void> {
  const { link, study, canvas } = modeler;

  // Read it, before anything of the study on the canvas is let go. What the reader could not place will be missing
  // from the next save, so it is said below, as `studyflow validate` says it.
  const warnings: string[] = [];
  const { metamodel } = study.model;
  const model = await parseStudy(studyText(metamodel, filename, content), metamodel, { onWarning: (message) => { warnings.push(message); } });

  // Let the file of the study being replaced go: carried across, the link would point auto-save at that file and
  // overwrite it with an unrelated study.
  link.unlink();

  // Load it. The undo history starts over, and nothing is edited since the trail's last stamp.
  await study.load(model, pastedImagesIn(filename, content));
  link.set({ stampedRevision: study.revision });

  // Name it after its file, where it names itself nothing: the one edit that is part of opening.
  const { root } = study;
  if (filename && !root.name) study.set({ id: root.id, attribute: 'name', value: filenameStem(filename) });

  // Link it to the file it came from: with a handle the next save writes back into it, without one a save still
  // writes that name in that format; an extension with no encoder leaves the study in no file. Everything up to
  // here is the file, not an edit of it, so there is nothing to write yet.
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
}

/** Reads one file onto the canvas, and says so when it cannot: false then. A `handle` links the file. */
export async function openDiagramFile(
  modeler: Editor,
  file: File,
  handle?: FileSystemFileHandle,
): Promise<boolean> {
  if (!isOpenable(file.name)) {
    notify('error', openInvalidMessage());
    return false;
  }
  try {
    const content = isBinaryDiagram(file.name) ? await file.arrayBuffer() : await file.text();
    await openStudy(modeler, { filename: file.name, content, file, handle });
    return true;
  } catch (err: any) {
    // The file by its name, and what went wrong in the reader's first line; the rest (a parser's position, a snippet) is the console's.
    const reason = String(err?.message ?? '').split('\n')[0].trim();
    notify('error', reason ? t('Could not open {name}: {reason}', { name: file.name, reason }) : OPEN_FAILURE_MESSAGE);
    console.error(err);
    return false;
  }
}

/**
 * Picking a diagram to open: the File System Access picker where the browser has one, the only way to come
 * away holding a writable handle (so saves write back into the file), else the hidden `<input>`, which the
 * CLI and the e2e specs drive (`open-file-input`) and so stays mounted. `onOpened` runs once a file is on the canvas.
 */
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

/**
 * Opens one of the recent files (`app/diagram/recentFiles.ts`), linked as it was: by its handle, or over the URL the
 * desktop app serves it at. It must run inside a click: the browser asks again about a file of the disk's from an
 * earlier session. A file that is no longer there leaves the list.
 */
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
  return openDiagramFile(modeler, file, handle);
}

/** The handle behind a dropped file, where the browser offers one. */
export async function droppedHandle(item: DataTransferItem): Promise<FileSystemFileHandle | undefined> {
  const handle = await item.getAsFileSystemHandle?.().catch(() => null);
  return handle?.kind === 'file' ? (handle as FileSystemFileHandle) : undefined;
}
