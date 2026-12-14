/**
 * The plugins the Settings leave on, the shipped schemas as the boot read them, and loading one turned on while the
 * modeler runs. Turning a plugin off waits for a reload: the study read again without it would drop its elements.
 */

import { parseStudy } from '@core/document';
import { loadSchemas, SCHEMA_MODELS, SCHEMA_NAMES } from '@core/notation/loader';
import type { SchemaModel } from '@core/notation/moddlePackage';
import { cell } from '@modeler/app/cell';
import { installedSchemas, isServedByCli } from '@modeler/app/installedSchemas';
import { readSources, sourceOrder, type SchemaSourceId, type SourceState } from '@modeler/app/schemaSources';
import { getSettings } from '@modeler/app/settings/store';
import type { Editor } from '@modeler/app/editor/port';

/** The shipped schemas the modeler booted with, what came of each source, and the Settings that chose them. */
type Shipped = {
  models: readonly SchemaModel[];
  /** The source each schema came from, by prefix. */
  from: Record<string, SchemaSourceId>;
  states: Record<SchemaSourceId, SourceState>;
  order: readonly SchemaSourceId[];
  url: string;
};

const shipped = cell<Shipped>({
  models: SCHEMA_MODELS,
  from: {},
  states: { local: { state: 'skipped' }, remote: { state: 'skipped' }, packaged: { state: 'read', prefixes: [] } },
  order: [],
  url: '',
});

/** The shipped schemas as the boot read them, what came of each source, and the Settings it read them by. */
export const shippedSchemas = (): Shipped => shipped.get();

/** Read the shipped schemas, once, before the editor boots and after the installed ones, which say whether `studyflow ui`
 * serves the page: each from the highest source in the Settings' order that has it (`schemaSources.ts`), the local
 * folder only there. */
export async function fetchShippedSchemas(): Promise<readonly SchemaModel[]> {
  const { schemaSources, schemasUrl } = getSettings();
  const order = sourceOrder(schemaSources);
  const { models, from, states } = await readSources(SCHEMA_MODELS, { order, url: schemasUrl, page: document.baseURI, local: isServedByCli() });
  for (const [id, state] of Object.entries(states)) {
    if (state.state === 'failed') console.info(`[studyflow schema] the ${id} schemas could not be read: ${state.reason}`);
  }
  shipped.set({ models, from, states, order, url: schemasUrl });
  return models;
}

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
  const metamodel = loadSchemas(wanted, installedSchemas().map(({ model }) => model), shipped.get().models);
  const before = study.revision;
  await study.load(await parseStudy(study.toYaml({ pastedImages: true }), metamodel), study.pastedImages());
  // The study is the same one, read again: reading it moved its revision, and no edit did.
  modeler.link.carry(before);
}
