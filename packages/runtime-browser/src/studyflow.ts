import { checkMappings } from '@core/checks/values';
import { BPMN, STUDYFLOW, SUB_PROCESS_TYPES } from '@core/constants';
import { sha256Hex } from '@core/digest';
import { looksLikeXml, xmlToStudy } from '@core/document';
import { modelIndexOf, planOf, type Plan } from '@core/engine';
import { StudyModel, idOf, type Element } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import type { StateTree } from '@core/model/state';
import { readStudy } from '@core/model/yaml/text';
import type { FlowNode } from '@runner/flow';
import type { ValidationIssue } from '@runner/nodes/types';
import { bindParameters, elementsIn, listIn, type BoundParameters } from '@runner/parameters';

/** The steps besides tasks; anything else in a process is ignored. */
const FLOW_NODE_TYPES: ReadonlySet<string> = new Set<string>([
  BPMN.StartEvent,
  BPMN.EndEvent,
  BPMN.ChoreographyTask,
  BPMN.CallActivity,
  BPMN.SubProcess,
  BPMN.AdHocSubProcess,
  BPMN.Transaction,
  BPMN.ExclusiveGateway,
  BPMN.InclusiveGateway,
  BPMN.ParallelGateway,
  BPMN.EventBasedGateway,
  BPMN.IntermediateThrowEvent,
  BPMN.IntermediateCatchEvent,
]);

export type Studyflow = {
  model: StudyModel;
  /** Those of the study as written: a link's value, filled into a text of the model, can hide one or make one. */
  yamlMistakes: ValidationIssue[];
  /** The steps a node module may have a screen for. */
  flowNodes: Map<string, FlowNode>;
  /** Read once the link's values are bound. */
  plan: Plan;
  parameters: BoundParameters;
  /** As deposited; a session walks a copy. */
  state: StateTree;
  /** `seed` on the `studyflow:Study` the plan reads, which a `seed` parameter binds to. */
  seed?: number;
  /** The id and the name of the root that holds the Study: a process, or the collaboration its pools sit in. */
  studyId?: string;
  studyflowId?: string;
  /** The digest of the exact source the run was delivered from. */
  studyflowHash: string;
};

export async function parseStudyflow(
  text: string,
  metamodel: Metamodel,
  parameters: Record<string, string> = {},
): Promise<Studyflow> {
  const model = looksLikeXml(text)
    ? await xmlToStudy(text, metamodel, { asWritten: true })
    : new StudyModel(readStudy(text, metamodel), metamodel);

  const process = model.study.roots.find((root) => model.host(root) === BPMN.Process);
  if (!process) {
    throw new Error('This file holds no study.');
  }
  // The Study the plan reads. A plain BPMN file carries none; the run makes one, so a link's `seed` still has somewhere to go.
  const { root, study = { type: STUDYFLOW.Study } } = modelIndexOf(model);
  if (!model.studyOf(root)) {
    root.extensionElements = [...listIn(root.extensionElements), study];
    model.reindex();
  }

  const yamlMistakes = checkMappings(model).map(({ elementId, severity, message }) => ({ nodeId: elementId, severity, message }));
  const { wired, ...bound } = bindParameters(model, process, study, parameters);

  const flowNodes = new Map<string, FlowNode>();
  const processes = new Map(model.study.roots.filter((root) => model.host(root) === BPMN.Process).map((root) => [root.id, root]));
  const gathered = new Set<Element>();

  const gather = (container: Element): void => {
    if (gathered.has(container)) return;
    gathered.add(container);
    const children = elementsIn(container.flowElements).filter((el) => typeof el.id === 'string');
    for (const el of children) {
      const type = model.host(el);
      if (!FLOW_NODE_TYPES.has(type) && !model.isA(el, BPMN.Task)) continue;
      flowNodes.set(el.id!, {
        id: el.id!,
        type,
        extensionType: model.extensionType(el),
        element: el,
        model,
        parameters: wired.get(el.id!) ?? {},
      });
    }
    for (const el of children) {
      if (SUB_PROCESS_TYPES.has(model.host(el))) gather(el);
      // The process a call activity calls runs in its place, so its steps are this page's too.
      const ref = model.host(el) === BPMN.CallActivity ? el.calledElement : undefined;
      const called = processes.get((typeof ref === 'string' ? ref : idOf(ref)) ?? undefined);
      if (called) gather(called);
    }
  };
  gather(process);

  const holder = model.parentOf(study) ?? study;
  const studyId = holder.id || undefined;
  const seed = Number(study.seed);
  return {
    model,
    yamlMistakes,
    flowNodes,
    plan: planOf(model),
    parameters: bound,
    state: structuredClone(model.study.state ?? {}) as StateTree,
    seed: Number.isFinite(seed) ? seed : undefined,
    studyId,
    studyflowId: typeof holder.name === 'string' && holder.name ? holder.name : studyId,
    studyflowHash: await sha256Hex(text),
  };
}
