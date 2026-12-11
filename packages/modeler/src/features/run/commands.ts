import { clearDiagramHandoff, createDiagramHandoff } from '@core/storage';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** Carries no seed: the runner takes the study's own, and runs unseeded when the study pins none. */
export type OpenRunnerCommand = {
  type: 'OpenRunner';
  /** Tab claimed by the click handler; see `openRunnerTab`. Omit and this opens its own. */
  target?: Window | null;
  /** The values the study expects of the link that opens it, by name: the link carries them. */
  values?: Readonly<Record<string, string>>;
};

/** Reported in the modeler's tab: the runner tab either never opened or has nothing to read. */
export class OpenRunnerError extends Error {}

function fail(message: string): never {
  console.warn(message);
  throw new OpenRunnerError(message);
}

const POPUP_BLOCKED = t('Could not open the runner. Allow pop-ups for this site and try again.');

/** Must be called synchronously from the click handler: `window.open` is only honoured while the gesture is live, and the async hand-off would land after it expires. */
export function openRunnerTab(): Window | null {
  return window.open('', '_blank');
}

export async function runOpenRunner(modeler: Editor, command: OpenRunnerCommand): Promise<void> {
  // `undefined` means the caller never tried; `null` means it tried and the browser said no.
  const target = command.target === undefined ? openRunnerTab() : command.target;
  if (!target) fail(POPUP_BLOCKED);

  let xml: string;
  try {
    xml = await modeler.study.toXml();
  } catch (err) {
    target.close();
    throw err;
  }

  const { id, result } = createDiagramHandoff(xml);
  if (result !== 'ok') {
    target.close();
    clearDiagramHandoff(id);
    fail(
      result === 'quota'
        ? t('Could not start the runner: browser storage is full. Reset the app from Settings > Advanced and try again.')
        : t('Could not start the runner. Allow it for this site and try again.'),
    );
  }

  // The study's values first, so a name of the runner's own (`diagram`) stays the runner's.
  const params = new URLSearchParams({ ...command.values, diagram: id });

  // Absolute: the blank tab's own base URL is `about:blank`, which a relative path resolves against.
  const url = new URL(`./run/?${params.toString()}`, window.location.href).href;
  try {
    target.location.replace(url);
  } catch {
    // A tab the user closed while the diagram was serializing.
    clearDiagramHandoff(id);
    fail(POPUP_BLOCKED);
  }
}
