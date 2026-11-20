import type { Metamodel } from '@core/model/metamodel';
import { metamodelOf } from '@core/model/packages';
import { setCatalog } from '@core/notation';
import type { SchemaModel } from '@core/notation/moddlePackage';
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

/** The metamodel of the shipped schemas `prefixes` names (the required ones always), with `installed`, the schemas of
 * skills installed beside the app (`studyflow skill add`), which load whenever given. What compiling them found wrong
 * is warned of here, and kept on the metamodel's catalog (`diagnostics`). */
export function loadSchemas(prefixes: string[], installed: SchemaModel[] = []): Metamodel {
  const enabled = new Set(prefixes);
  for (const schema of SCHEMAS) if (schema.required) enabled.add(schema.prefix);

  const own = new Set(SCHEMA_MODELS.map((model) => model.prefix));
  const models = sortSchemas([
    ...SCHEMA_MODELS.filter((model) => enabled.has(model.prefix)),
    ...installed.filter((model) => !own.has(model.prefix)),
  ]);

  const metamodel = metamodelOf(models);

  for (const diagnostic of metamodel.catalog.diagnostics) {
    console.warn(`[studyflow schema] ${diagnostic}`);
  }

  setCatalog(metamodel.catalog);
  return metamodel;
}

/** The metamodel of every shipped schema, with `installed`. */
export function loadAllSchemas(installed: SchemaModel[] = []): Metamodel {
  return loadSchemas(SCHEMA_NAMES, installed);
}
