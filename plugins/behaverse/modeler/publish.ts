import { Study } from '@canvas/index.ts';
import type { Editor } from '@modeler/app/editor/port';
import { API_BASE, PUBLISHED_NAME } from '@plugins/behaverse/account';

/** Sends a copy of the study that holds `name`, which its runs are saved under; the open study takes the name once the server
 * has the copy. */
export async function publishStudy({ study }: Editor, name: string, apiKey: string): Promise<void> {
  const write = (into: Study) => into.set({ id: into.root.id, attribute: PUBLISHED_NAME, value: name });
  const copy = await Study.open(study.toYaml(), { metamodel: study.model.metamodel });
  write(copy);
  const xml = await copy.toXml();

  // A study opened before the server answers is not the one it got.
  let replaced = false;
  const unsubscribe = study.on('change', ({ cause }) => { replaced ||= cause === 'load'; });
  const response = await fetch(`${API_BASE}/v1/studies/${encodeURIComponent(name)}/studyflow`, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml',
      Authorization: `Bearer ${apiKey}`,
    },
    body: xml,
  }).finally(unsubscribe);

  if (response.status === 401 || response.status === 403) {
    throw new Error('The API key was rejected. Sign in again from Settings > Behaverse, then retry.');
  }
  if (response.status === 409) {
    throw new Error('Another account has already published a study with this name. Choose another name, then retry.');
  }
  if (!response.ok) {
    throw new Error(`Publishing failed (HTTP ${response.status}). Check the study name and your connection, then retry.`);
  }
  if (!replaced) write(study);
}
