import { BPMN } from '@core/constants';
import { parseImplementationRef } from '@core/implementation';
import { idOf, isElement, type Element, type StudyModel, type Value } from '@core/model/index';
import type { FlowNode } from '@runner/flow';

/** An attribute of a step as text: what its schema entry holds, or a raw `cognitive:` one the file spells. */
export function readBehaverseAttribute(model: StudyModel, element: Element, attributeName: string): string | undefined {
  for (const value of [model.attributeOrDefault(element, attributeName), element[`cognitive:${attributeName}`]]) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/** The build that plays a task naming none. */
const DEFAULT_BUILD = 'assessment-unity';

/** The build the task's `implementation` names (`behaverse://assessment-unity@26.10.1`), its release aside, or its
 * `runtime`, which the model reads as one; null for another plugin's scheme, whose task that plugin plays. */
export function buildOf(node: FlowNode): string | null {
  const implementation = readBehaverseAttribute(node.model, node.element, 'implementation');
  if (!implementation) return DEFAULT_BUILD;
  const parsed = parseImplementationRef(implementation);
  if (!parsed.ok) return implementation;
  return parsed.value.scheme === 'behaverse' ? parsed.value.ref : null;
}

type Actor = { kind: string; model: string };

/** Most explicit first: the receiving band, else a message flow's other end, else the task's own pool. `kind` is
 * empty when none names an actor. */
export function actorOf(model: StudyModel, task: Element): Actor {
  const initiating = idOf(task.initiatingParticipantRef);
  let candidates = listIn(task.participantRef).map(idOf).filter((id) => id && id !== initiating)
    .map((id) => model.get(id!)).filter((participant): participant is Element => !!participant);
  if (candidates.length === 0) candidates = messagePartnersOf(model, task);
  if (candidates.length === 0) candidates = poolsOf(model, task);
  for (const participant of candidates) {
    for (const typed of [participant, ...model.entries(participant)]) {
      const type = typed.type.toLowerCase();
      if (type === 'reachy:robot') return { kind: 'robot', model: '' };
      if (type === 'studyflow:actor') {
        const read = (name: string): Value | undefined => typed[name] ?? model.attributeOrDefault(participant, name);
        return { kind: String(read('actorType') ?? 'human'), model: String(read('implementation') ?? '') };
      }
    }
  }
  return { kind: '', model: '' };
}

const listIn = (value: Value | undefined): Value[] => (Array.isArray(value) ? value : []);

function processOf(model: StudyModel, element: Element): Element | undefined {
  let process = model.parentOf(element);
  while (process && model.host(process) !== BPMN.Process) process = model.parentOf(process);
  return process;
}

function collaborationsOf(model: StudyModel): Element[] {
  return model.study.roots.filter((root) => model.host(root) === BPMN.Collaboration);
}

/** The participants whose process holds the element. */
function poolsOf(model: StudyModel, element: Element): Element[] {
  const process = processOf(model, element);
  if (!process) return [];
  return collaborationsOf(model)
    .flatMap((collaboration) => listIn(collaboration.participants).filter(isElement))
    .filter((participant) => idOf(participant.processRef) === process.id);
}

// The messages a task exchanges, as a message flow's `messageRef` → `itemRef` → `structureRef` names them.
const TRIAL = 'cognitive:Trial';
const RESPONSE = 'cognitive:Response';

function messageStructureOf(model: StudyModel, flow: Element): string {
  const message = model.get(idOf(flow.messageRef) ?? undefined);
  return String(model.get(idOf(message?.itemRef) ?? undefined)?.structureRef ?? '');
}

/** A flow naming its message outranks one that does not; two partners left is an ambiguity to fix in the diagram,
 * not to guess. */
function messagePartnersOf(model: StudyModel, element: Element): Element[] {
  const typed: Element[] = [];
  const untyped: Element[] = [];
  for (const flow of collaborationsOf(model).flatMap((collaboration) => listIn(collaboration.messageFlows).filter(isElement))) {
    const source = idOf(flow.sourceRef);
    const target = idOf(flow.targetRef);
    if (source !== element.id && target !== element.id) continue;
    const outgoing = source === element.id;
    const structure = messageStructureOf(model, flow);
    if (structure && structure !== TRIAL && structure !== RESPONSE) continue; // another plugin's exchange
    if (structure && (structure === TRIAL) !== outgoing) {
      throw new Error(`message flow '${flow.id}' carries ${structure} the wrong way: trials leave the task, responses come back`);
    }
    const other = model.get((outgoing ? target : source) ?? undefined);
    const into = structure ? typed : untyped;
    for (const participant of !other ? [] : model.host(other) === BPMN.Participant ? [other] : poolsOf(model, other)) {
      if (!into.includes(participant)) into.push(participant);
    }
  }
  const partners = typed.length > 0 ? typed : untyped;
  if (partners.length > 1) {
    throw new Error(`${element.id} exchanges messages with ${partners.map((p) => p.id).join(', ')}: name the message each flow `
      + `carries (messageRef, ${TRIAL} or ${RESPONSE}), or keep one partner`);
  }
  return partners;
}

/** The `agentic:Prompt` data object wired into the task. */
function promptIn(model: StudyModel, task: Element): Element | undefined {
  for (const association of listIn(task.dataInputAssociations).filter(isElement)) {
    for (const ref of listIn(association.sourceRef)) {
      const source = model.get(idOf(ref) ?? undefined);
      if (source && [source, ...model.entries(source)].some((typed) => typed.type.toLowerCase() === 'agentic:prompt')) return source;
    }
  }
  return undefined;
}

/** Its template text, '' when none is wired. */
export function promptOf(model: StudyModel, task: Element): string {
  const prompt = promptIn(model, task);
  return prompt ? String(model.attributeOrDefault(prompt, 'template') ?? '') : '';
}

/** The Prompt a model taking the task is told, which the screen reads itself. */
export function readsOf(node: FlowNode): string[] {
  const prompt = actorOf(node.model, node.element).kind === 'llm' ? promptIn(node.model, node.element) : undefined;
  return prompt?.id ? [prompt.id] : [];
}

/** `claude://<model>` or `ollama://<model>`, as the actor's `implementation` writes it; there is no default. */
export function splitModel(ref: string, taskId: string): ['claude' | 'ollama', string] {
  const [, provider, model] = /^(claude|ollama):\/\/(.+)$/.exec(ref) ?? [];
  if (!model) {
    throw new Error(`The model taking '${taskId}' names none it can call: set its implementation to claude://<model> or ollama://<model>.`);
  }
  return [provider as 'claude' | 'ollama', model];
}
