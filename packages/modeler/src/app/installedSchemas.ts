import { SCHEMAS } from '@core/notation/loader';
import { fromModdleYaml, type SchemaModel } from '@core/notation/moddlePackage';
import { INSTALLED_SKILLS_LIST } from '@core/served';
import { cell } from '@modeler/app/cell';

/**
 * The schemas of the skills installed beside the CLI (`studyflow skill add`): `studyflow ui` serves them as
 * `installed-skills.json` beside the app, and the modeler loads them with its own, always; one whose prefix a shipped
 * schema has is the shipped one's. Where nothing serves the file (the web app, the dev server), there are none.
 */
export type InstalledSchema = { skill: string; description: string; model: SchemaModel };

const installed = cell<readonly InstalledSchema[]>([]);

/** The installed schemas the modeler booted with. */
export const installedSchemas = (): readonly InstalledSchema[] => installed.get();

/** The installed schemas the page is served with; none where nothing serves the file, or it cannot be read. */
async function served(): Promise<InstalledSchema[]> {
  try {
    const response = await fetch(new URL(INSTALLED_SKILLS_LIST, document.baseURI));
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return [];
    const skills = await response.json() as { skill: string; description: string; schema: string; source: string }[];
    return skills.flatMap(({ skill, description, schema, source }) => {
      try {
        const model = fromModdleYaml(source, schema);
        return SCHEMAS.some((shipped) => shipped.prefix === model.prefix) ? [] : [{ skill, description, model }];
      } catch (err) {
        console.error(`[studyflow skill] the installed skill ${skill}'s schema ${schema} failed to parse and was not loaded:`, err);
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
