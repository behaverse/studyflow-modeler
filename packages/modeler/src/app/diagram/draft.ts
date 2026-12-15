import { digestOf } from '@core/digest';
import { persisted, STORAGE_KEYS, stringCodec, type WriteResult } from '@core/storage';
import { cell } from '@modeler/app/cell';
import { notify } from '@modeler/app/noticeStore';
import { t } from '@modeler/app/i18n';

const autosaveStore = persisted<string>(STORAGE_KEYS.autosaveDiagram, stringCodec, '');

type Failure = 'quota' | 'unavailable' | 'failed';
/** Each failure is said once, until the copy is cleared. */
const said = cell<readonly Failure[]>([]);

function firstTime(failure: Failure): boolean {
  if (said.get().includes(failure)) return false;
  said.set([...said.get(), failure]);
  return true;
}

export function loadAutosavedDiagram(): string | undefined {
  return autosaveStore.peek() || undefined;
}

/** Names a copy to its link. An insecure page has no `crypto.subtle`, and no file to link either. */
export async function copyDigest(xml: string): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  return digestOf(xml);
}

export function saveAutosavedDiagram(xml: string): WriteResult {
  const result = autosaveStore.save(xml);
  if (result !== 'ok') reportOnce(result === 'quota' ? 'quota' : 'unavailable');
  return result;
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
  said.set([]);
}
