import { SCHEMAS } from '@core/notation/loader';
import { fromModdleYaml, type SchemaModel } from '@core/notation/moddlePackage';
import { INSTALLED_PLUGINS_LIST, type ServedSchema } from '@core/served';
import { cell } from '@modeler/app/cell';

/**
 * The schemas of the plugins installed beside the CLI (`studyflow plugin add`): `studyflow ui` serves them as
 * `installed-plugins.json` beside the app, and the modeler loads them with its own, always; one whose prefix a shipped
 * schema has is the shipped one's. Where nothing serves the file (the web app, the dev server), there are none.
 */
export type InstalledSchema = { plugin: string; description: string; model: SchemaModel };

const installed = cell<readonly InstalledSchema[]>([]);
/** Whether `studyflow ui` serves the page: only it serves the list, empty or not. */
const servedByCli = cell(false);

/** Whether the page is the desktop app's, served by `studyflow ui`, and so has what it serves beside it. */
export const isServedByCli = (): boolean => servedByCli.get();

/** The installed schemas the modeler booted with. */
export const installedSchemas = (): readonly InstalledSchema[] => installed.get();

/** The installed schemas the page is served with; none where nothing serves the file, or it cannot be read. */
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

/** Read the installed schemas the page is served with, once, before the editor boots. */
export async function fetchInstalledSchemas(): Promise<SchemaModel[]> {
  installed.set(await served());
  return installed.get().map(({ model }) => model);
}
