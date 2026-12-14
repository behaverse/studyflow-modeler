/**
 * Starting the modeler, in the order it happens: the features it is handed, on or off by the Settings; the schemas the
 * Settings leave on, read from the schemas repository or the packaged ones (`plugins.ts`), and the installed plugins'; the study (the copy this browser kept, else a new one); the editor on a
 * canvas of its own, the core's commands and those of the features that are on, and auto-save; the file the last
 * session was linked to, and the file `?open=` names; then the watch on the linked file, and what each feature runs on
 * the editor. The page renders the app once this has an editor to hand it (`index.tsx`), so no view waits for one.
 */
import new_diagram from '#assets/new_diagram.studyflow.yaml?raw';
import { Study } from '@canvas/index.ts';
import type { Metamodel } from '@core/model/metamodel';
import { loadSchemas } from '@core/notation/loader';
import { fetchInstalledSchemas } from '@modeler/app/installedSchemas';
import { notify } from '@modeler/app/noticeStore';
import { enabledSchemas, fetchShippedSchemas } from '@modeler/app/plugins';
import { CORE_BUS, connectBus } from '@modeler/app/bus';
import type { FeatureModule } from '@modeler/app/feature';
import { activeFeatures, keepFeatures, resolveFeatures } from '@modeler/app/features';
import { modeOf } from '@modeler/app/mode';
import { attachReviewWatch } from '@modeler/app/review/watch';
import { attachAutosave } from '@modeler/app/diagram/autosave';
import { supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { getExportFormat, type ExportFormat, type ExportFormatId } from '@modeler/app/diagram/formats';
import { browserLinkStore } from '@modeler/app/diagram/handleStore';
import { attachPastedImageNotice } from '@modeler/app/diagram/pastedImageNotice';
import { clearAutosavedDiagram, copyDigest, loadAutosavedDiagram } from '@modeler/app/diagram/draft';
import { rememberRecentFile } from '@modeler/app/diagram/recentFiles';
import { servedFile, servedFileHandle } from '@modeler/app/diagram/servedFile';
import { mountEditor } from '@modeler/app/editor/mount';
import type { Editor } from '@modeler/app/editor/port';
import { openDiagramFile } from '@modeler/app/open/openFile';
import { getSettings } from '@modeler/app/settings/store';
import { surface } from '@modeler/app/ui/styles';
import { t } from '@modeler/app/i18n';

export async function boot(doc: Document, features: readonly FeatureModule[]): Promise<Editor> {
  keepFeatures(resolveFeatures(features, getSettings().disabledFeatures));
  // The installed schemas first: their list says whether `studyflow ui` serves the page, and so a local folder.
  const installed = await fetchInstalledSchemas();
  const metamodel = loadSchemas(enabledSchemas(), installed, await fetchShippedSchemas());
  const draft = getSettings().diagramAutoSave === 'local' ? loadAutosavedDiagram() : undefined;
  const { study, copy } = await firstStudy(draft, metamodel);

  // The canvas is drawn in an element of its own, which the app places in its layout (`Modeler.tsx`).
  const container = doc.createElement('div');
  container.className = `grow ${surface.canvas}`;
  container.dataset.testid = 'modeler-canvas';
  const editor = mountEditor({ container, study, linkStore: browserLinkStore });
  connectBus(editor, [...CORE_BUS, ...activeFeatures().flatMap(({ bus }) => (bus ? [bus] : []))]);
  attachAutosave(editor);
  attachPastedImageNotice(editor);

  const open = new URLSearchParams(doc.location.search).get('open');
  await pickLinkBackUp(editor, open === null ? copy : undefined)
    .catch((err) => console.warn('Could not restore the linked file.', err));
  if (open !== null) await openFromUrl(editor, open, doc.location.href);
  // The linked file is watched for a version written into it elsewhere, which comes in for review while editing.
  attachReviewWatch(editor, () => modeOf(editor) !== 'edit');
  for (const { feature } of activeFeatures()) feature.attach?.(editor);
  return editor;
}

const onWarning = (warning: string) => console.warn('Canvas import warning:', warning);

/** The study the editor starts on: the autosaved one if it opens, with the copy it came back from, else a new one. */
async function firstStudy(autosaved: string | undefined, metamodel: Metamodel): Promise<{ study: Study; copy?: string }> {
  if (autosaved) {
    try {
      return { study: await Study.open(autosaved, { metamodel, onWarning }), copy: autosaved };
    } catch (err) {
      console.warn('Could not open the autosaved study; starting a new one, and the autosave is cleared.', err);
      clearAutosavedDiagram();
    }
  }
  return { study: await Study.open(new_diagram, { metamodel, onWarning }) };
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
 * Pick the previous session's file back up, but only with the copy of the study the canvas was restored from (`copy`),
 * which is the one the link kept speaks of. Without a restored study this is a fresh blank canvas, and a link would
 * point saving at a file this study never came from: the link an earlier load left is let go. So it is where `?open=`
 * replaces the canvas and links its own file. Permission has reset to `prompt` unless the app is installed, so a
 * restored link usually waits for a click to write.
 */
async function pickLinkBackUp(editor: Editor, copy: string | undefined): Promise<void> {
  if (copy === undefined || !supportsFileSystemAccess()) {
    editor.link.unlink();
    return;
  }
  const file = await editor.link.restore(formatOf, await copyDigest(copy));
  // A linked file is one the New Study dialog offers again.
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
    notify('error', t('Could not open {url}: {reason}', { url, reason: err instanceof Error ? err.message : String(err) }));
  }
}
