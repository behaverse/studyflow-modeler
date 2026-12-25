/** What both apps know of the Behaverse server: its address, the key the sign-in hands back, whether runs are recorded, and
 * the name a study is published under. */
import type { StudyModel } from '@core/model/index';
import { persisted, storageKey, stringCodec } from '@core/storage';

/** Sign-in, publishing a study and saving its runs all go here. */
export const API_BASE = 'https://api.behaverse.org';
export const API_DOCS = `${API_BASE}/docs`;

const apiKeyStore = persisted<string>(storageKey('api-key'), stringCodec, '');

export function getApiKey(): string | undefined {
  return apiKeyStore.peek();
}

export function setApiKey(key: string | undefined | null): void {
  if (!key) apiKeyStore.clear();
  else apiKeyStore.save(key);
}

const recordEventsStore = persisted<string>(storageKey('record-events'), stringCodec, '');

export function shouldRecordEvents(): boolean {
  return recordEventsStore.peek() === '1';
}

export function setRecordEvents(enabled: boolean): void {
  if (enabled) recordEventsStore.save('1');
  else recordEventsStore.clear();
}

/** Publishing writes it on the study's root, and the runner saves the study's runs under it. */
export const PUBLISHED_NAME = 'publishedName';

export function publishedNameOf(model: StudyModel): string | undefined {
  const root = model.primaryRoot();
  const name = root && model.attribute(root, PUBLISHED_NAME);
  return typeof name === 'string' ? name : undefined;
}
