import { xmlToStudy } from '@core/document';
import { StudyModel, type Element } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { readStudy } from '@core/model/yaml/text';
import { buildExportModel, type ExportModel } from '@modeler/app/export/model';
import { freshMetamodel } from './schemas';
import { exampleXml } from './utils';

export type FakeModelerOptions = {
  diagramName?: string;
  /** Defaults to a fresh metamodel of the shipped schemas. */
  metamodel?: Metamodel;
};

/** A partial `Editor`: the exporters ask it only for the study's elements, its model and the root's name. */
function fakeModeler(model: StudyModel, { diagramName }: FakeModelerOptions = {}): any {
  const listed = [...model.elements()].filter((element) => !ROOT_TYPES.has(model.host(element)));
  return {
    study: {
      root: { id: 'Process_1', kind: 'root', type: 'bpmn:Process', ...(diagramName ? { name: diagramName } : {}) },
      list: () => listed.map((element) => ({ id: element.id, kind: 'node', type: model.host(element) })),
      model,
    },
  };
}

/** A process holding `elements`, spelled as a file spells them. */
export function fakeExportModel(elements: Element[], options: FakeModelerOptions = {}): ExportModel {
  const metamodel = options.metamodel ?? freshMetamodel();
  const doc = { id: 'D', definitions: { targetNamespace: 'http://bpmn.io/schema/bpmn' }, Process_1: { type: 'bpmn:Process', flowElements: elements } };
  return buildExportModel(fakeModeler(new StudyModel(readStudy(structuredClone(doc), metamodel, () => {}), metamodel), options));
}

/** A `bpmnType` element whose attributes sit on its `extensionType` entry. */
export function wrapperElement(
  bpmnType: string,
  extensionType: string,
  { id, name, ...attributes }: Record<string, any>,
): Element {
  return { type: bpmnType, id, ...(name === undefined ? {} : { name }), extensionElements: [{ type: extensionType, ...attributes }] };
}

export function dataInput(source: Element): Element {
  return { type: 'bpmn:DataInputAssociation', sourceRef: [source.id!] };
}

export function dataOutput(target: Element): Element {
  return { type: 'bpmn:DataOutputAssociation', targetRef: target.id! };
}

/** The root elements a diagram is named after. */
const ROOT_TYPES = new Set(['bpmn:Process', 'bpmn:Collaboration', 'bpmn:Choreography']);

export async function exampleExportModel(name: string): Promise<ExportModel> {
  const model = await xmlToStudy(await exampleXml(name), freshMetamodel());
  const root = model.study.roots.find((element) => ROOT_TYPES.has(model.host(element)));
  const exported = buildExportModel(fakeModeler(model, { diagramName: typeof root?.name === 'string' ? root.name : undefined }));
  // An empty model would pass every exporter's check while testing nothing.
  if (exported.elements.length === 0) throw new Error(`${name}: the export model holds no elements`);
  return exported;
}
