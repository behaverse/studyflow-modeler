/** The one place moddle reads and writes. */
import { BpmnModdle } from 'bpmn-moddle';

import { BPMN } from '@core/constants';
import { exchangesToTasks, tasksToExchanges } from '@core/document/choreography';
import { studyToDefinitions } from '@core/document/deserialize';
import { dropForeignElements } from '@core/document/format';
import { expandIoSpecification, inlineIoSpecification } from '@core/document/io-specification';
import { definitionsToYamlDoc } from '@core/document/serialize';
import type { Moddle } from '@core/document/moddle';
import { liftState, lowerState } from '@core/document/state';
import { StudyModel } from '@core/model/index';
import { choreographyToProcessIn, headlessPlaneToProcessIn } from '@core/model/choreography';
import type { Metamodel } from '@core/model/metamodel';
import { bpmnPackages } from '@core/notation/bpmn';
import { writtenStudy } from '@core/model/yaml/write';
import { readStudy } from '@core/model/yaml/text';

const BPMN_PREFIXES = new Set(bpmnPackages().map((pkg) => pkg.prefix));

const moddles = new WeakMap<Metamodel, Moddle>();

export function looksLikeXml(text: string): boolean {
  return /^﻿?\s*</.test(text);
}

/** One per metamodel, each with its own copy of the packages, since moddle rewrites what it registers. */
export function moddleOf(metamodel: Metamodel): Moddle {
  let moddle = moddles.get(metamodel);
  if (!moddle) {
    const schemas = metamodel.packages.filter((pkg) => !BPMN_PREFIXES.has(pkg.prefix));
    moddle = new BpmnModdle(structuredClone(Object.fromEntries(schemas.map((pkg) => [pkg.prefix, pkg])))) as Moddle;
    moddles.set(metamodel, moddle);
  }
  return moddle;
}

/** Led by the element's id: "unknown attribute <name>" alone points nowhere. */
function readerWarning(warning: any): string {
  const message = warning?.message ?? String(warning);
  return warning?.element?.id ? `${warning.element.id}: ${message}` : message;
}

/**
 * Data inputs are read into the YAML's compact form, so a study digests alike in either spelling; `asWritten` keeps
 * them as declared, for a run to hand on.
 */
export async function xmlToStudy(xml: string, metamodel: Metamodel, { asWritten = false, onWarning }: { asWritten?: boolean; onWarning?: (message: string) => void } = {}): Promise<StudyModel> {
  const { rootElement: definitions, warnings } = await moddleOf(metamodel).fromXML(xml);
  for (const warning of warnings) onWarning?.(readerWarning(warning));
  dropForeignElements(definitions, onWarning);
  tasksToExchanges(definitions);
  if (!asWritten) inlineIoSpecification(definitions);
  // moddle's reader has already reported what it could not place; the study's reader would only repeat it.
  const model = new StudyModel(readStudy(definitionsToYamlDoc(definitions), metamodel, () => {}), metamodel);
  choreographyToProcessIn(model);
  headlessPlaneToProcessIn(model);
  liftState(model);
  return model;
}

/** A `.studyflow.yaml` or BPMN XML. */
export async function parseStudy(text: string, metamodel: Metamodel, options: { asWritten?: boolean; onWarning?: (message: string) => void } = {}): Promise<StudyModel> {
  if (looksLikeXml(text)) return xmlToStudy(text, metamodel, options);
  const model = new StudyModel(readStudy(text, metamodel, options.onWarning), metamodel);
  choreographyToProcessIn(model);
  return model;
}

/** Written from the study as its file holds it, so the XML says what the YAML says. */
export async function studyToXml(model: StudyModel): Promise<string> {
  const moddle = moddleOf(model.metamodel);
  const written = new StudyModel(writtenStudy(model.study, model.metamodel), model.metamodel);
  lowerState(written);
  const definitions = studyToDefinitions(written.study, written.metamodel, moddle);
  exchangesToTasks(definitions);
  expandIoSpecification(definitions);
  const { xml } = await moddle.toXML(definitions, { format: true });
  return declareStructurePrefixes(xml, written);
}

/** moddle declares only the namespaces of what it writes, not of a QName in a value, so a `structureRef` (an
 * `xs:QName`) naming an otherwise unused plugin needs its prefix declared here. */
function declareStructurePrefixes(xml: string, model: StudyModel): string {
  const root = /<([\w.-]+:)?definitions\b[^>]*>/.exec(xml);
  if (!root) return xml;
  const declarations = new Set<string>();
  for (const element of model.study.roots) {
    if (model.host(element) !== BPMN.ItemDefinition || typeof element.structureRef !== 'string') continue;
    const prefix = /^([A-Za-z_][\w.-]*):/.exec(element.structureRef)?.[1];
    const pkg = prefix ? model.metamodel.package(prefix) : undefined;
    if (prefix && pkg?.uri && !root[0].includes(`xmlns:${prefix}=`)) declarations.add(` xmlns:${prefix}="${pkg.uri}"`);
  }
  const end = root.index + root[0].length - 1; // the root tag's closing `>`
  return declarations.size ? xml.slice(0, end) + [...declarations].join('') + xml.slice(end) : xml;
}
