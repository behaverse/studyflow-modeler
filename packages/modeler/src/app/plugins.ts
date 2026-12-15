/** Turning a plugin off waits for a reload: reading the study again without it would drop its elements. */

import { parseStudy } from '@core/document';
import { loadSchemas, SCHEMA_MODELS, SCHEMA_NAMES } from '@core/notation/loader';
import type { SchemaModel } from '@core/notation/moddlePackage';
import { cell } from '@modeler/app/cell';
import { installedSchemas, isServedByCli } from '@modeler/app/installedSchemas';
import { readSources, sourceOrder, type SchemaSourceId, type SourceState } from '@modeler/app/schemaSources';
import { getSettings } from '@modeler/app/settings/store';
import type { Editor } from '@modeler/app/editor/port';

type Shipped = {
  models: readonly SchemaModel[];
  /** By prefix. */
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

export const shippedSchemas = (): Shipped => shipped.get();

/** Call after `fetchInstalledSchemas`, which says whether `studyflow ui` serves the page, and so the local folder. */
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

export function enabledSchemas(): string[] {
  const { disabledSchemas } = getSettings();
  return SCHEMA_NAMES.filter((prefix) => !disabledSchemas.includes(prefix));
}

/** Reads the study again in place on a metamodel with the newly enabled schemas, so the editor and its canvas stay. */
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
  // Reading the study again moved its revision; no edit did.
  modeler.link.carry(before);
}
