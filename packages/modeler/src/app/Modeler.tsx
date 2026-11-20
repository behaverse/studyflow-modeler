import { useEffect, useRef, useState } from 'react';

import new_diagram from '#assets/new_diagram.studyflow.yaml?raw';
import { Study } from '@canvas/index.ts';
import type { Metamodel } from '@core/model/metamodel';
import { loadSchemas } from '@core/notation/loader';
import { fetchInstalledSchemas } from '@modeler/app/installedSchemas';
import { mountEditor } from '@modeler/editor/mount';
import { enabledSchemas } from '@modeler/app/skills';
import { connectCommandBus } from '@modeler/commandBus';
import { clearAutosavedDiagram, getSettings, loadAutosavedDiagram } from '@modeler/settings/store';
import { attachAutosave } from '@modeler/diagram/autosave';
import { attachPastedImageNotice } from '@modeler/diagram/pastedImageNotice';
import { supportsFileSystemAccess } from '@modeler/diagram/fileHandle';
import { getExportFormat, type ExportFormat, type ExportFormatId } from '@modeler/diagram/formats';
import { browserLinkStore } from '@modeler/diagram/handleStore';
import { rememberRecentFile } from '@modeler/diagram/recentFiles';
import { notify } from '@modeler/app/noticeStore';
import { openDiagramFile } from '@modeler/open/openFile';
import { servedFile, servedFileHandle } from '@modeler/diagram/servedFile';
import { surface, text } from '@modeler/ui/styles';
import { ICONS } from '@modeler/icons';
import type { Editor } from '@modeler/editor/port';

const s = {
  root: 'relative flex flex-1 h-full',
  loading: `absolute inset-0 z-10 flex text-center ${surface.canvas}`,
  loadingSpinner: 'm-auto animate-spin',
  loadingIcon: `${ICONS.spinner} text-stone-500 text-[3rem]`,
  bootError: `absolute inset-0 z-10 flex items-center justify-center p-8 ${surface.canvas}`,
  bootErrorText: `max-w-prose text-sm ${text.muted}`,
  canvas: `grow ${surface.canvas}`,
} as const;

const openParam = (): string | null => new URLSearchParams(window.location.search).get('open');

/** `?open=<url>` (what `studyflow ui <file>` passes) fetches that diagram onto the canvas, over any restored draft.
 * A file the server writes back is linked, so Save goes into it, in its own format. */
async function openFromUrl(editor: Editor): Promise<void> {
  const url = openParam();
  if (!url) return;
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    const name = decodeURIComponent(new URL(url, window.location.href).pathname.split('/').pop() ?? '');
    const served = await servedFile(response.clone(), name);
    if (served) await openDiagramFile(editor, served, servedFileHandle(url, name));
    else await openDiagramFile(editor, new File([await response.blob()], name));
  } catch (err) {
    notify('error', `Could not open ${url}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Mount the editor in `container` with the shipped schemas the user has not turned off and the installed ones, on the
 * autosaved diagram if it opens, else a new one. */
async function bootEditor(container: HTMLElement, autosaved: string | undefined): Promise<Editor> {
  const metamodel = loadSchemas(enabledSchemas(), await fetchInstalledSchemas());
  return mountEditor({ container, study: await openStudy(autosaved, metamodel), linkStore: browserLinkStore });
}

const onWarning = (warning: string) => console.warn('Canvas import warning:', warning);

/** The format a stored link names, or nothing for one this build no longer writes. */
function formatOf(id: ExportFormatId): ExportFormat | undefined {
  try {
    return getExportFormat(id);
  } catch {
    return undefined;
  }
}

/**
 * Pick the previous session's file back up, but only when the canvas was restored along with it. Without the restored
 * diagram this is a fresh blank canvas, and a link would point saving at a file this diagram never came from: the
 * link an earlier load left is let go. Permission has reset to `prompt` unless the app is installed, so a restored
 * link usually waits for a click to write. `?open=` replaces the canvas and links its own file, so nothing earlier is
 * picked back up.
 */
async function pickLinkBackUp(editor: Editor, restored: boolean): Promise<void> {
  if (!restored || openParam() || !supportsFileSystemAccess()) {
    editor.link.unlink();
    return;
  }
  const file = await editor.link.restore(formatOf);
  // A linked file is one the New dialog offers again.
  if (file) void rememberRecentFile(file.handle);
}

/** The autosaved diagram if it opens, else a new one. */
async function openStudy(autosaved: string | undefined, metamodel: Metamodel): Promise<Study> {
  if (autosaved) {
    try {
      return await Study.open(autosaved, { metamodel, onWarning });
    } catch (err) {
      console.warn('Could not open the autosaved study; starting a new one, and the autosave is cleared.', err);
      clearAutosavedDiagram();
    }
  }
  return Study.open(new_diagram, { metamodel, onWarning });
}

/** The canvas and the boot that puts an editor on it; `onReady` hands the editor to the app. */
export function Modeler({ onReady }: { onReady: (editor: Editor) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isLoading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    let detach: (() => void) | undefined;
    let created: Editor | undefined;

    /** An editor taken up: the app's commands on it, its autosave, and the app's hold on it. */
    const takeUp = (editor: Editor) => {
      created = editor;
      connectCommandBus(editor);
      const stopAutosave = attachAutosave(editor);
      const stopNotice = attachPastedImageNotice(editor);
      detach = () => {
        stopAutosave();
        stopNotice();
      };
      // One facade per editor (so its revision counter spans the editor's whole life); the app holds it from here on.
      onReady(editor);
    };

    const initialXml = getSettings().diagramAutoSave === 'local' ? loadAutosavedDiagram() : undefined;
    bootEditor(containerRef.current!, initialXml)
      .then((editor: Editor) => {
        // Boot is async: under StrictMode the cleanup below runs before this resolves.
        if (cancelled) {
          editor?.destroy?.();
          return;
        }
        pickLinkBackUp(editor, !!initialXml).catch((err) => console.warn('Could not restore the linked file.', err));
        takeUp(editor);
        setLoading(false);
        openFromUrl(editor);
      })
      .catch((err: unknown) => {
        console.error('Error creating modeler:', err);
        if (cancelled) return;
        setBootError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
      detach?.();
      created?.destroy?.();
    };
  }, [onReady]);

  return (
    <div className={s.root}>
      <div className={s.canvas} data-testid="modeler-canvas" ref={containerRef} />
      {isLoading && (
        <div className={s.loading} data-testid="modeler-loading">
          <div role="status" className={s.loadingSpinner} aria-label="Loading modeler">
            <span className={s.loadingIcon}></span>
            <span className="sr-only">Loading...</span>
          </div>
        </div>
      )}
      {bootError && (
        <div className={s.bootError} data-testid="modeler-boot-error" role="alert">
          <p className={s.bootErrorText}>
            The modeler could not start. Reload the page to try again.  {bootError}
          </p>
        </div>
      )}
    </div>
  );
}
