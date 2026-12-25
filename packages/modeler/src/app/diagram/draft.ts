import { digestOf } from '@core/digest';
import { jsonCodec, persisted, STORAGE_KEYS, stringCodec, type WriteResult } from '@core/storage';
import { cell } from '@modeler/app/cell';
import { notify } from '@modeler/app/noticeStore';
import { t } from '@modeler/app/i18n';

export type KeptCopy = {
  text: string;
  /** It holds changes that are in no file. */
  changed: boolean;
};

const autosaveStore = persisted<string>(STORAGE_KEYS.autosaveDiagram, stringCodec, '');
/** Beside the copy; one that does not say counts as changed, so nothing is lost unasked. */
const changedStore = persisted<boolean>(STORAGE_KEYS.autosaveChanged, jsonCodec(), true);

type Failure = 'quota' | 'unavailable' | 'failed';
/** Each failure is said once, until the copy is cleared. */
const said = cell<readonly Failure[]>([]);

function firstTime(failure: Failure): boolean {
  if (said.get().includes(failure)) return false;
  said.set([...said.get(), failure]);
  return true;
}

export function loadAutosavedDiagram(): KeptCopy | undefined {
  const text = autosaveStore.peek();
  return text ? { text, changed: changedStore.load() } : undefined;
}

/** Names a copy to its link. An insecure page has no `crypto.subtle`, and no file to link either. */
export async function copyDigest(xml: string): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  return digestOf(xml);
}

export function saveAutosavedDiagram({ text, changed }: KeptCopy): WriteResult {
  const result = autosaveStore.save(text);
  if (result === 'ok') markAutosavedDiagram(changed);
  else reportOnce(result === 'quota' ? 'quota' : 'unavailable');
  return result;
}

/** The copy stands, and what a file holds of it moved: a save, a download. */
export function markAutosavedDiagram(changed: boolean): void {
  if (autosaveStore.peek()) changedStore.save(changed);
}

export function reportAutosaveFailure(err: unknown): void {
  if (!firstTime('failed')) return;
  console.warn('Auto-save failed: the study could not be serialized.', err);
  notify('warning', t('Auto-save failed: the study could not be written, so no copy was stored. Save it now if you need to keep it.'));
}

function reportOnce(kind: 'quota' | 'unavailable'): void {
  if (!firstTime(kind)) return;
  notify('warning',
    kind === 'quota'
      ? t('Browser storage is full, so auto-save stopped. Save the study to keep it.')
      : t('This browser keeps no local storage, so auto-save is off. Save the study to keep it.'));
}

export function clearAutosavedDiagram(): void {
  autosaveStore.clear();
  changedStore.clear();
  said.set([]);
}
