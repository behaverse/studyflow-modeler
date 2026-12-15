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

  // `Modeler.tsx` places this element in its layout.
  const container = doc.createElement('div');
  container.className = `grow ${surface.canvas}`;
  container.dataset.testid = 'modeler-canvas';
  const editor = mountEditor({ container, study, linkStore: browserLinkStore });
  attachAutosave(editor);
  attachPastedImageNotice(editor);

  const open = new URLSearchParams(doc.location.search).get('open');
  await pickLinkBackUp(editor, open === null ? copy : undefined)
    .catch((err) => console.warn('Could not restore the linked file.', err));
  if (open !== null) await openFromUrl(editor, open, doc.location.href);
  // A version written into the linked file elsewhere comes in for review.
  attachReviewWatch(editor, () => modeOf(editor) !== 'edit');
  for (const { feature } of activeFeatures()) feature.attach?.(editor);
  return editor;
}

const onWarning = (warning: string) => console.warn('Canvas import warning:', warning);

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

/** `?open=<url>` is what `studyflow ui <file>` passes; a file the server writes back is linked, so Save goes into it. */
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
