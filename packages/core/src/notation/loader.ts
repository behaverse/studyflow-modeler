import { buildCatalog, setCatalog } from '@core/notation';
import { toModdlePackages, type SchemaModel } from '@core/notation/moddlePackage';
import { buildManifest, sortSchemas, type SchemaInfo } from '@core/notation/manifest';
import { readSkills, type SkillFailure, type SkillManifest } from '@core/notation/skill';

/** Every skill is a folder with a `SKILL.md`; its front matter says what the skill contributes. */
const manifestSources = import.meta.glob('@skills/*/SKILL.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Every YAML under the skills but their examples, by path; a skill's `schema` picks its own out of these. */
const yamlSources = import.meta.glob(['@skills/*/**/*.yaml', '!**/examples/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** The shipped skills, read once from what Vite bundled (`readSkills`, which a spec gives the same files from disk). */
const shipped = readSkills(
  Object.fromEntries(Object.entries(manifestSources).map(([path, source]) => [path.split('/').at(-2) ?? path, source])),
  (folder, file) => yamlSources[Object.keys(yamlSources).find((path) => path.endsWith(`/${folder}/${file}`)) ?? ''],
);
for (const { sourceName, message } of shipped.failures) console.error(`[studyflow skill] ${sourceName} was not loaded: ${message}`);

/** What of the shipped skills did not read, which Settings and `studyflow validate` say. */
export const SCHEMA_LOAD_FAILURES: readonly SkillFailure[] = shipped.failures;

export const SKILLS: SkillManifest[] = shipped.skills.map((skill) => skill.manifest);

export const SCHEMA_MODELS: SchemaModel[] = sortSchemas(shipped.skills.flatMap((skill) => skill.schemas));

export const SCHEMAS: SchemaInfo[] = buildManifest(SCHEMA_MODELS);

export const SCHEMA_NAMES: string[] = SCHEMAS.map((schema) => schema.prefix);

/** The schemas the shipped skill `name` brings, in load order: none for a skill that brings none. */
export function schemasOfSkill(name: string): SchemaModel[] {
  return sortSchemas(shipped.skills.find((skill) => skill.manifest.name === name)?.schemas ?? []);
}

/** The shipped schemas `prefixes` names (the required ones always), with `installed`, the schemas of skills installed
 * beside the app (`studyflow skill add`), which load whenever given. */
export async function loadSchemas(prefixes: string[], installed: SchemaModel[] = []): Promise<Record<string, any>> {
  const enabled = new Set(prefixes);
  for (const schema of SCHEMAS) if (schema.required) enabled.add(schema.prefix);

  const own = new Set(SCHEMA_MODELS.map((model) => model.prefix));
  const models = sortSchemas([
    ...SCHEMA_MODELS.filter((model) => enabled.has(model.prefix)),
    ...installed.filter((model) => !own.has(model.prefix)),
  ]);

  const catalog = buildCatalog(models);

  for (const diagnostic of catalog.diagnostics) {
    console.warn(`[studyflow schema] ${diagnostic}`);
  }

  setCatalog(catalog);
  return Object.fromEntries(models.map((model) => [model.prefix, toModdlePackages(model, models)]));
}

export function loadAllSchemas(installed: SchemaModel[] = []): Promise<Record<string, any>> {
  return loadSchemas(SCHEMA_NAMES, installed);
}
