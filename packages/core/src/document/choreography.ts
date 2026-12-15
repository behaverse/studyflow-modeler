import { BPMN } from '@core/constants';
import type { ModdleElement } from '@core/document/moddle';

function isChoreographyTaskBo(el: ModdleElement | null | undefined): boolean {
  return el?.$type === BPMN.ChoreographyTask;
}

/** Itself included; references are not followed. */
function* contained(root: any, seen = new Set<any>()): Generator<any> {
  if (!root || typeof root !== 'object' || !root.$type || seen.has(root)) return;
  seen.add(root);
  yield root;
  for (const p of root.$descriptor?.properties ?? []) {
    if (p.isReference) continue;
    const value = root[p.name];
    for (const child of Array.isArray(value) ? value : [value]) yield* contained(child, seen);
  }
}

/** The diagram's references included. */
function retarget(definitions: any, from: any, to: any): void {
  for (const element of contained(definitions)) {
    for (const p of element.$descriptor?.properties ?? []) {
      if (!p.isReference) continue;
      const value = element[p.name];
      if (value === from) element[p.name] = to;
      else if (Array.isArray(value) && value.includes(from)) element[p.name] = value.map((ref: any) => (ref === from ? to : ref));
    }
  }
}

/** Only what `to`'s type declares too. */
function transplant(to: any, from: any, skip: Set<string>): void {
  const declared = to.$descriptor?.propertiesByName ?? {};
  for (const p of from.$descriptor?.properties ?? []) {
    const value = from[p.name];
    if (skip.has(p.name) || !declared[p.name] || value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    if (!Object.prototype.hasOwnProperty.call(from, p.name)) continue; // a default, not a value
    to.set(p.name, value);
    if (!p.isReference) for (const child of Array.isArray(value) ? value : [value]) if (child?.$type) child.$parent = to;
  }
  Object.assign(to.$attrs, from.$attrs);
}

/** In the same place in its container and in every reference. */
function retype(definitions: any, from: any, type: string, skip: Set<string>): any {
  const to = definitions.$model.create(type, { id: from.id });
  transplant(to, from, skip);
  const container = from.$parent;
  to.$parent = container;
  container.set('flowElements', container.get('flowElements').map((el: any) => (el === from ? to : el)));
  retarget(definitions, from, to);
  return to;
}

const EXCHANGE_OWN = new Set(['participantRef', 'initiatingParticipantRef', 'messageFlowRef', 'exchange', 'participants', 'initiator']);

/**
 * BPMN allows a choreography task only in a choreography, and without data, so the XML writes one in a process as a
 * `bpmn:task` marked `studyflow:exchange`.
 */
export function exchangesToTasks(definitions: any): void {
  const exchanges = [...contained(definitions)].filter((el) => isChoreographyTaskBo(el) && el.$parent?.$type !== BPMN.Choreography);
  for (const exchange of exchanges) {
    const task = retype(definitions, exchange, BPMN.Task, EXCHANGE_OWN);
    task.set('exchange', true);
    const participants = exchange.get('participantRef') ?? [];
    if (participants.length > 0) task.set('participants', participants);
    if (exchange.get('initiatingParticipantRef')) task.set('initiator', exchange.get('initiatingParticipantRef'));
  }
}

/** The inverse of {@link exchangesToTasks}. */
export function tasksToExchanges(definitions: any): void {
  const tasks = [...contained(definitions)].filter((el) => el.$type === BPMN.Task && el.get('exchange') === true);
  for (const task of tasks) {
    const exchange = retype(definitions, task, BPMN.ChoreographyTask, EXCHANGE_OWN);
    const participants = task.get('participants') ?? [];
    if (participants.length > 0) exchange.set('participantRef', participants);
    if (task.get('initiator')) exchange.set('initiatingParticipantRef', task.get('initiator'));
  }
}
