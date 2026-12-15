import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { BpmnModdle } from 'bpmn-moddle';

import { metamodelOf } from '@core/model/packages';
import type { Metamodel } from '@core/model/metamodel';
import { StudyModel } from '@core/model/index';
import { studyToXml, xmlToStudy } from '@core/document';
import { readStudy, studyText } from '@core/model/yaml/text';
import { fromModdleYaml, toModdlePackages, type SchemaModel } from '@core/notation/moddlePackage';
import { buildManifest, sortSchemas, type SchemaInfo } from '@core/notation/manifest';
import { readPlugins, type PluginFailure } from '@core/notation/plugin';

/** The shipped schemas read from disk by `readPlugins`, as `notation/loader.ts` reads them through Vite. */

const PLUGINS_DIR = path.join(process.cwd(), 'plugins');

function readShipped(): ReturnType<typeof readPlugins> {
  const folders = readdirSync(PLUGINS_DIR).filter((name) => existsSync(path.join(PLUGINS_DIR, name, 'SKILL.md')));
  return readPlugins(
    Object.fromEntries(folders.map((name) => [name, readFileSync(path.join(PLUGINS_DIR, name, 'SKILL.md'), 'utf8')])),
    (folder, file) => (existsSync(path.join(PLUGINS_DIR, folder, file)) ? readFileSync(path.join(PLUGINS_DIR, folder, file), 'utf8') : undefined),
  );
}

/** Empty, as a spec holds: a schema that failed to read would otherwise only be missing from every spec. */
export const SCHEMA_FAILURES: PluginFailure[] = readShipped().failures;

function readModels(): SchemaModel[] {
  return readShipped().plugins.flatMap((plugin) => plugin.schemas);
}

export const SCHEMAS: SchemaInfo[] = buildManifest(readModels());

export const VOCABULARIES: { plugin: string; required: boolean }[] = readShipped().plugins
  .filter((plugin) => plugin.schemas.length > 0)
  .map((plugin) => ({ plugin: plugin.manifest.name, required: plugin.schemas.every((model) => model.required === true) }));

/** A fresh parse, in load order, for a caller to change. */
export function loadSchemaModels(): SchemaModel[] {
  return sortSchemas(readModels());
}

/** The `lab` fixture schema, the one place a `connectsTo` allow-list is declared. */
export function connectsToFixture(): SchemaModel {
  const file = path.join(process.cwd(), 'tests/fixtures/connects-to.moddle.yaml');
  return fromModdleYaml(readFileSync(file, 'utf8'), 'tests/fixtures/connects-to.moddle.yaml');
}

export function freshMetamodel(): Metamodel {
  return metamodelOf(loadSchemaModels());
}

const METAMODEL = freshMetamodel();

/** `text` is a `.studyflow.yaml` file. */
export function studyModel(text: string, onWarning: (message: string) => void = () => {}): StudyModel {
  return new StudyModel(readStudy(text, METAMODEL, onWarning), METAMODEL);
}

/** `.studyflow.yaml` text as BPMN XML. */
export function xmlOf(text: string): Promise<string> {
  return studyToXml(studyModel(text));
}

/** BPMN XML as `.studyflow.yaml` text. */
export async function yamlOf(xml: string, onWarning?: (message: string) => void): Promise<string> {
  const model = await xmlToStudy(xml, METAMODEL, { onWarning });
  return studyText(model.study, model.metamodel);
}

/** On its own copy of the packages, which moddle rewrites as it registers them. */
export function freshModdle(): any {
  const models = loadSchemaModels();
  return new BpmnModdle(Object.fromEntries(models.map((model) => [model.prefix, toModdlePackages(model, models)]))) as any;
}
