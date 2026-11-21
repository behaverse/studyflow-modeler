/**
 * Starting the modeler, in the order it happens: the schemas the Settings leave on and the installed skills', the
 * study (the copy this browser kept, else a new one), the editor on a canvas of its own, the app's commands and its
 * auto-save on it, the file the last session was linked to, and the file `?open=` names. The page renders the app
 * once this has an editor to hand it (`index.tsx`), so no view waits for one.
 */
import new_diagram from '#assets/new_diagram.studyflow.yaml?raw';
import { Study } from '@canvas/index.ts';
import type { Metamodel } from '@core/model/metamodel';
import { loadSchemas } from '@core/notation/loader';
import { fetchInstalledSchemas } from '@modeler/app/installedSchemas';
import { notify } from '@modeler/app/noticeStore';
import { enabledSchemas } from '@modeler/app/skills';
import { connectCommandBus } from '@modeler/commandBus';
import { attachAutosave } from '@modeler/diagram/autosave';
import { supportsFileSystemAccess } from '@modeler/diagram/fileHandle';
import { getExportFormat, type ExportFormat, type ExportFormatId } from '@modeler/diagram/formats';
import { browserLinkStore } from '@modeler/diagram/handleStore';
import { attachPastedImageNotice } from '@modeler/diagram/pastedImageNotice';
import { clearAutosavedDiagram, loadAutosavedDiagram } from '@modeler/diagram/draft';
import { rememberRecentFile } from '@modeler/diagram/recentFiles';
import { servedFile, servedFileHandle } from '@modeler/diagram/servedFile';
import { mountEditor } from '@modeler/editor/mount';
import type { Editor } from '@modeler/editor/port';
import { openDiagramFile } from '@modeler/open/openFile';
import { getSettings } from '@modeler/settings/store';
import { surface } from '@modeler/ui/styles';

export async function boot(doc: Document): Promise<Editor> {
  const metamodel = loadSchemas(enabledSchemas(), await fetchInstalledSchemas());
  const draft = getSettings().diagramAutoSave === 'local' ? loadAutosavedDiagram() : undefined;
  const study = await firstStudy(draft, metamodel);

  // The canvas is drawn in an element of its own, which the app places in its layout (`Modeler.tsx`).
  const container = doc.createElement('div');
  container.className = `grow ${surface.canvas}`;
  container.dataset.testid = 'modeler-canvas';
  const editor = mountEditor({ container, study, linkStore: browserLinkStore });
  connectCommandBus(editor);
  attachAutosave(editor);
  attachPastedImageNotice(editor);

  const open = new URLSearchParams(doc.location.search).get('open');
  await pickLinkBackUp(editor, draft !== undefined && open === null)
    .catch((err) => console.warn('Could not restore the linked file.', err));
  if (open !== null) await openFromUrl(editor, open, doc.location.href);
  return editor;
}

const onWarning = (warning: string) => console.warn('Canvas import warning:', warning);

/** The study the editor starts on: the autosaved one if it opens, else a new one. */
async function firstStudy(autosaved: string | undefined, metamodel: Metamodel): Promise<Study> {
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

/** The format a stored link names, or nothing for one this build no longer writes. */
function formatOf(id: ExportFormatId): ExportFormat | undefined {
  try {
    return getExportFormat(id);
  } catch {
    return undefined;
  }
}

/**
 * Pick the previous session's file back up, but only when the canvas was restored along with it (`restored`). Without
 * the restored diagram this is a fresh blank canvas, and a link would point saving at a file this diagram never came
 * from: the link an earlier load left is let go. So it is where `?open=` replaces the canvas and links its own file.
 * Permission has reset to `prompt` unless the app is installed, so a restored link usually waits for a click to write.
 */
async function pickLinkBackUp(editor: Editor, restored: boolean): Promise<void> {
  if (!restored || !supportsFileSystemAccess()) {
    editor.link.unlink();
    return;
  }
  const file = await editor.link.restore(formatOf);
  // A linked file is one the New dialog offers again.
  if (file) void rememberRecentFile(file.handle);
}

/**
 * `?open=<url>` (what `studyflow ui <file>` passes) fetches that diagram onto the canvas, over any restored draft.
 * A file the server writes back is linked, so Save goes into it, in its own format.
 */
async function openFromUrl(editor: Editor, url: string, page: string): Promise<void> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    const name = decodeURIComponent(new URL(url, page).pathname.split('/').pop() ?? '');
    const served = await servedFile(response.clone(), name);
    if (served) await openDiagramFile(editor, served, servedFileHandle(url, name));
    else await openDiagramFile(editor, new File([await response.blob()], name));
  } catch (err) {
    notify('error', `Could not open ${url}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
