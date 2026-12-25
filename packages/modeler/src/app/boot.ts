/** The page renders the app once `boot` has an editor to hand it (`index.tsx`), so no view waits for one. */
import new_diagram from '#assets/new_diagram.studyflow.yaml?raw';
import { Study } from '@canvas/index.ts';
import type { Metamodel } from '@core/model/metamodel';
import { loadSchemas } from '@core/notation/loader';
import { fetchInstalledSchemas } from '@modeler/app/installedSchemas';
import { notify } from '@modeler/app/noticeStore';
import { enabledSchemas, fetchShippedSchemas } from '@modeler/app/plugins';
import type { FeatureModule } from '@modeler/app/feature';
import { activeFeatures, keepFeatures, resolveFeatures } from '@modeler/app/features';
import { modeOf } from '@modeler/app/mode';
import { attachReviewWatch } from '@modeler/app/review/watch';
import { attachAutosave } from '@modeler/app/diagram/autosave';
import { supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { getExportFormat, type ExportFormat, type ExportFormatId } from '@modeler/app/diagram/formats';
import { browserLinkStore } from '@modeler/app/diagram/handleStore';
import { attachPastedImageNotice } from '@modeler/app/diagram/pastedImageNotice';
import { clearAutosavedDiagram, copyDigest, loadAutosavedDiagram, type KeptCopy } from '@modeler/app/diagram/draft';
import { rememberRecentFile } from '@modeler/app/diagram/recentFiles';
import { servedFile, servedFileHandle } from '@modeler/app/diagram/servedFile';
import { mountEditor } from '@modeler/app/editor/mount';
import type { Editor } from '@modeler/app/editor/port';
import { openDiagramFile } from '@modeler/app/open/openFile';
import { asksAboutUnsaved } from '@modeler/app/open/unsaved';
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

  // `Modeler.tsx` places this element in its layout.
  const container = doc.createElement('div');
  container.className = `grow ${surface.canvas}`;
  container.dataset.testid = 'modeler-canvas';
  const editor = mountEditor({ container, study, linkStore: browserLinkStore });
  // Its changes were made in an earlier load, which this one's revisions do not count.
  if (copy?.changed) editor.link.set({ savedRevision: undefined });
  const keepCopy = attachAutosave(editor);
  attachPastedImageNotice(editor);

  await pickLinkBackUp(editor, copy?.text)
    .catch((err) => console.warn('Could not restore the linked file.', err));
  const open = new URLSearchParams(doc.location.search).get('open');
  if (open !== null) {
    const opening = openFromUrl(editor, keepCopy, open, doc);
    // Unsaved changes are asked about over their study, so the page shows first; with none, it shows with the linked one open.
    if (!editor.link.dirty) await opening;
  }
  // A version written into the linked file elsewhere comes in for review.
  attachReviewWatch(editor, () => modeOf(editor) !== 'edit' || asksAboutUnsaved());
  for (const { feature } of activeFeatures()) feature.attach?.(editor);
  return editor;
}

const onWarning = (warning: string) => console.warn('Canvas import warning:', warning);

async function firstStudy(copy: KeptCopy | undefined, metamodel: Metamodel): Promise<{ study: Study; copy?: KeptCopy }> {
  if (copy) {
    try {
      return { study: await Study.open(copy.text, { metamodel, onWarning }), copy };
    } catch (err) {
      console.warn('Could not open the autosaved study; starting a new one, and the autosave is cleared.', err);
      clearAutosavedDiagram();
    }
  }
  return { study: await Study.open(new_diagram, { metamodel, onWarning }) };
}

/** Undefined for a format this build no longer writes. */
function formatOf(id: ExportFormatId): ExportFormat | undefined {
  try {
    return getExportFormat(id);
  } catch {
    return undefined;
  }
}

/** Only a restored study keeps its link: on a blank canvas it would point Save at a file this study never came from. */
async function pickLinkBackUp(editor: Editor, copy: string | undefined): Promise<void> {
  if (copy === undefined || !supportsFileSystemAccess()) {
    editor.link.unlink();
    return;
  }
  const file = await editor.link.restore(formatOf, await copyDigest(copy));
  // A linked file is one the New Study dialog offers again.
  if (file) void rememberRecentFile(file.handle);
}

/** `?open=<url>`, from a docs page or `studyflow ui <file>`; a file the server writes back is linked, so Save goes into it. */
async function openFromUrl(editor: Editor, keepCopy: () => Promise<boolean>, url: string, doc: Document): Promise<void> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    const name = decodeURIComponent(new URL(url, doc.location.href).pathname.split('/').pop() ?? '');
    const served = await servedFile(response.clone(), name);
    const opened = served
      ? await openDiagramFile(editor, served, servedFileHandle(url, name))
      : await openDiagramFile(editor, new File([await response.blob()], name));
    if (opened === false) dropOpenParameter(doc);
    if (!opened || served) return;
    // Left in the address, it would open the original over the edits at the next load. A served file is linked through it.
    const stop = editor.study.on('change', async () => {
      if (!(await keepCopy())) return;
      stop();
      dropOpenParameter(doc);
    });
  } catch (err) {
    notify('error', t('Could not open {url}: {reason}', { url, reason: err instanceof Error ? err.message : String(err) }));
  }
}

function dropOpenParameter(doc: Document): void {
  const address = new URL(doc.location.href);
  address.searchParams.delete('open');
  doc.defaultView!.history.replaceState(null, '', address);
}
