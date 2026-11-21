/**
 * The copy of the study this browser keeps while auto-save's local copy is on (Settings): what a reload restores. It
 * holds the study's text alone, so `diagram/autosave.ts` keeps none of a study holding pasted images.
 */
import { persisted, STORAGE_KEYS, stringCodec, type WriteResult } from '@core/storage';
import { notify } from '@modeler/app/noticeStore';

const autosaveStore = persisted<string>(STORAGE_KEYS.autosaveDiagram, stringCodec, '');

const warnedFor = new Set<'quota' | 'unavailable' | 'failed'>();

export function loadAutosavedDiagram(): string | undefined {
  return autosaveStore.peek() || undefined;
}

export function saveAutosavedDiagram(xml: string): WriteResult {
  const result = autosaveStore.save(xml);
  if (result !== 'ok') reportOnce(result === 'quota' ? 'quota' : 'unavailable');
  return result;
}

export function reportAutosaveFailure(err: unknown): void {
  if (warnedFor.has('failed')) return;
  warnedFor.add('failed');
  console.warn('Auto-save failed: the study could not be serialized.', err);
  notify('warning',
    'Auto-save failed: the study could not be written, so no copy was stored. '
    + 'Save it now if you need to keep it.');
}

function reportOnce(kind: 'quota' | 'unavailable'): void {
  if (warnedFor.has(kind)) return;
  warnedFor.add(kind);
  notify('warning',
    kind === 'quota'
      ? 'Browser storage is full, so auto-save stopped. Save the study to keep it.'
      : 'This browser keeps no local storage, so auto-save is off. Save the study to keep it.');
}

export function clearAutosavedDiagram(): void {
  autosaveStore.clear();
  warnedFor.clear();
}
