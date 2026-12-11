import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { BpmnModdle } from 'bpmn-moddle';

import { metamodelOf } from '@core/model/packages';
import type { Metamodel } from '@core/model/metamodel';
import { StudyModel } from '@core/model/index';
import { studyToXml, xmlToStudy } from '@core/document';
import { readStudy, studyText } from '@core/model/yaml';
import { fromModdleYaml, toModdlePackages, type SchemaModel } from '@core/notation/moddlePackage';
import { buildManifest, sortSchemas, type SchemaInfo } from '@core/notation/manifest';
import { readPlugins, type PluginFailure } from '@core/notation/plugin';

/**
 * The Node counterpart of `packages/core/src/notation/loader.ts`: the same files, read from disk rather than through
 * Vite's bundle, by the same function (`readPlugins`). A spec takes the shipped schemas' metamodel from
 * `freshMetamodel()`, and its catalog from that.
 */

const PLUGINS_DIR = path.join(process.cwd(), 'plugins');

/** Every shipped plugin and its schemas, parsed afresh. */
function readShipped(): ReturnType<typeof readPlugins> {
  const folders = readdirSync(PLUGINS_DIR).filter((name) => existsSync(path.join(PLUGINS_DIR, name, 'SKILL.md')));
  return readPlugins(
    Object.fromEntries(folders.map((name) => [name, readFileSync(path.join(PLUGINS_DIR, name, 'SKILL.md'), 'utf8')])),
    (folder, file) => (existsSync(path.join(PLUGINS_DIR, folder, file)) ? readFileSync(path.join(PLUGINS_DIR, folder, file), 'utf8') : undefined),
  );
}

/** What of the shipped plugins did not read: nothing, which tests/schemas.unit.spec.ts holds, since a schema that did not
 * read would otherwise only be missing from every spec. */
export const SCHEMA_FAILURES: PluginFailure[] = readShipped().failures;

/** Every schema, read as `loader.ts` reads it. */
function readModels(): SchemaModel[] {
  return readShipped().plugins.flatMap((plugin) => plugin.schemas);
}

export const SCHEMAS: SchemaInfo[] = buildManifest(readModels());

/** The shipped plugins that bring a vocabulary, by name, and whether every schema of it is required. */
export const VOCABULARIES: { plugin: string; required: boolean }[] = readShipped().plugins
  .filter((plugin) => plugin.schemas.length > 0)
  .map((plugin) => ({ plugin: plugin.manifest.name, required: plugin.schemas.every((model) => model.required === true) }));

/** A fresh parse of every schema, in load order, for a caller to change as it likes. */
export function loadSchemaModels(): SchemaModel[] {
  return sortSchemas(readModels());
}

/** The `lab` fixture schema, the one place a `connectsTo` allow-list is declared. */
export function connectsToFixture(): SchemaModel {
  const file = path.join(process.cwd(), 'tests/fixtures/connects-to.moddle.yaml');
  return fromModdleYaml(readFileSync(file, 'utf8'), 'tests/fixtures/connects-to.moddle.yaml');
}

/** The metamodel of BPMN and the shipped schemas, a new one per call. */
export function freshMetamodel(): Metamodel {
  return metamodelOf(loadSchemaModels());
}

const METAMODEL = freshMetamodel();

/** A study model of `text`, a `.studyflow.yaml` file, over the shipped schemas; `onWarning` hears what the reader says. */
export function studyModel(text: string, onWarning: (message: string) => void = () => {}): StudyModel {
  return new StudyModel(readStudy(text, METAMODEL, onWarning), METAMODEL);
}

/** `text`, a `.studyflow.yaml` file, as the BPMN XML the study writes. */
export function xmlOf(text: string): Promise<string> {
  return studyToXml(studyModel(text));
}

/** `xml`, a BPMN file, as the `.studyflow.yaml` the study it reads writes; `onWarning` hears what the reader says. */
export async function yamlOf(xml: string, onWarning?: (message: string) => void): Promise<string> {
  const model = await xmlToStudy(xml, METAMODEL, { onWarning });
  return studyText(model.study, model.metamodel);
}

/** A moddle over the shipped schemas that nothing else has parsed with: on its own copy of their packages, which
 * moddle rewrites as it registers them. */
export function freshModdle(): any {
  const models = loadSchemaModels();
  return new BpmnModdle(Object.fromEntries(models.map((model) => [model.prefix, toModdlePackages(model, models)]))) as any;
}
