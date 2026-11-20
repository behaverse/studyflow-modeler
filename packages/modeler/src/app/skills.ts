/**
 * Skills turned on while the modeler runs: the schemas loaded again with them, as a new metamodel, and the study read
 * again on it by the app's editor (`Modeler.tsx` listens). Turning a skill off waits for a reload: the study read again
 * without it would drop its elements.
 */

import type { Metamodel } from '@core/model/metamodel';
import { loadSchemas, SCHEMA_NAMES } from '@core/notation/loader';
import { fetchInstalledSchemas } from '@modeler/app/installedSchemas';
import { getSettings, setSettings } from '@modeler/settings/store';
import type { Editor } from '@modeler/editor/port';

/** Reads the study again on `metamodel`, in a new editor, which it returns. */
type Reopen = (metamodel: Metamodel) => Promise<Editor | undefined>;

let reopen: Reopen | undefined;

/** The app's editor, which reads its study again on a new metamodel. */
export function onSkillsChanged(handler: Reopen): () => void {
  reopen = handler;
  return () => { if (reopen === handler) reopen = undefined; };
}

/** The shipped schemas the Settings leave on: what the boot loads. */
export function enabledSchemas(): string[] {
  const { disabledSchemas } = getSettings();
  return SCHEMA_NAMES.filter((prefix) => !disabledSchemas.includes(prefix));
}

/**
 * Turn the schemas `prefixes` on, beside those `loaded` now (the open study's metamodel's): kept in the Settings,
 * loaded, and the study read again with them. Returns the editor that now holds the study when that is a new one.
 */
export async function turnOnSchemas(loaded: readonly string[], prefixes: readonly string[]): Promise<Editor | undefined> {
  setSettings({ disabledSchemas: getSettings().disabledSchemas.filter((prefix) => !prefixes.includes(prefix)) });
  if (prefixes.every((prefix) => loaded.includes(prefix))) return undefined;
  // What is loaded stays loaded: a schema turned off since the boot leaves at the next reload, not now.
  const wanted = SCHEMA_NAMES.filter((prefix) => loaded.includes(prefix) || enabledSchemas().includes(prefix));
  return reopen?.(loadSchemas(wanted, await fetchInstalledSchemas()));
}
