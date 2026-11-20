/**
 * The skills the Settings leave on, and loading one turned on while the modeler runs. Turning a skill off waits for a
 * reload: the study read again without it would drop its elements.
 */

import { parseStudy } from '@core/document';
import { loadSchemas, SCHEMA_NAMES } from '@core/notation/loader';
import { installedSchemas } from '@modeler/app/installedSchemas';
import { carryTrailStamping } from '@modeler/provenance/trail';
import { getSettings } from '@modeler/settings/store';
import type { Editor } from '@modeler/editor/port';

/** The shipped schemas the Settings leave on: what the boot loads. */
export function enabledSchemas(): string[] {
  const { disabledSchemas } = getSettings();
  return SCHEMA_NAMES.filter((prefix) => !disabledSchemas.includes(prefix));
}

/**
 * Load the schemas the Settings now leave on that the open study is not read with yet: the study as it stands, the
 * images pasted on it with it, is read again on a metamodel that has them, in place, so the editor and its canvas
 * stay. Nothing happens when the study has them all.
 */
export async function loadEnabledSchemas(modeler: Editor): Promise<void> {
  const { study } = modeler;
  const loaded = study.model.metamodel.catalog.schemas.map((schema) => schema.prefix);
  const enabled = enabledSchemas();
  if (enabled.every((prefix) => loaded.includes(prefix))) return;
  // What is loaded stays loaded: a schema turned off since the boot leaves at the next reload, not now.
  const wanted = SCHEMA_NAMES.filter((prefix) => loaded.includes(prefix) || enabled.includes(prefix));
  const metamodel = loadSchemas(wanted, installedSchemas().map(({ model }) => model));
  const before = study.revision;
  await study.load(await parseStudy(study.toYaml({ pastedImages: true }), metamodel), study.pastedImages());
  // The study is the same one, read again: reading it moved its revision, and no edit did.
  carryTrailStamping(modeler, before);
}
