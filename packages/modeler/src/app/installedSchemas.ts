import { SCHEMAS } from '@core/notation/loader';
import { fromModdleYaml, type SchemaModel } from '@core/notation/moddlePackage';
import { INSTALLED_PLUGINS_LIST, type ServedSchema } from '@core/served';
import { cell } from '@modeler/app/cell';

/** A plugin's schema installed beside the CLI (`studyflow plugin add`); a shipped schema wins its prefix. */
export type InstalledSchema = { plugin: string; description: string; model: SchemaModel };

const installed = cell<readonly InstalledSchema[]>([]);
/** Only `studyflow ui` serves the list, empty or not. */
const servedByCli = cell(false);

export const isServedByCli = (): boolean => servedByCli.get();

export const installedSchemas = (): readonly InstalledSchema[] => installed.get();

/** None where nothing serves the file (the web app, the dev server). */
async function served(): Promise<InstalledSchema[]> {
  try {
    const response = await fetch(new URL(INSTALLED_PLUGINS_LIST, document.baseURI));
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return [];
    servedByCli.set(true);
    const plugins = await response.json() as ServedSchema[];
    return plugins.flatMap(({ plugin, description, schema, source }) => {
      try {
        const model = fromModdleYaml(source, schema);
        return SCHEMAS.some((shipped) => shipped.prefix === model.prefix) ? [] : [{ plugin, description, model }];
      } catch (err) {
        console.error(`[studyflow plugin] the installed plugin ${plugin}'s schema ${schema} failed to parse and was not loaded:`, err);
        return [];
      }
    });
  } catch {
    return [];
  }
}

/** Once, before the editor boots. */
export async function fetchInstalledSchemas(): Promise<SchemaModel[]> {
  installed.set(await served());
  return installed.get().map(({ model }) => model);
}
