/**
 * A plain choreography task names two participants; a typed one (a cognitive task) presents itself on top, with its one
 * participant as the actor below.
 */
import { BPMN, STUDYFLOW } from '@core/constants';
import { elementsIn, idOf, isElement, isMapping, type Element, type StudyModel } from '@core/model/index';
import type { TypeCatalog } from '@core/notation';
import type { Ids } from '@core/model/items';
import { wiredIn } from '@core/model/parameters';
import { foldTyped } from '@core/model/yaml/read';
import { isHeadlessCollaboration } from '@core/model/root';

export const DEFAULT_TOP = 'Actor A';
export const DEFAULT_BOTTOM = 'Actor B';
const DEFAULT_PRESENTER = 'Task software';

export function isTypedChoreography(model: StudyModel, task: Element): boolean {
  return model.extensionType(task) !== undefined;
}

function participantsOf(model: StudyModel, task: Element): Element[] {
  const refs = Array.isArray(task.participantRef) ? task.participantRef : [];
  return refs.map((ref) => model.get(idOf(ref) ?? undefined)).filter((participant): participant is Element => !!participant);
}

export function actorIn(model: StudyModel, task: Element): Element | undefined {
  const participants = participantsOf(model, task);
  const initiating = idOf(task.initiatingParticipantRef);
  return participants.find((participant) => participant.id !== initiating) ?? participants[0];
}

/**
 * The upper band's text. `meta.choreographyBandLabel` names attributes in angle brackets (`Behaverse - <instrument>`),
 * since braces are a run's placeholders; wired Parameters fill them first.
 */
export function presenterIn(model: StudyModel, task: Element): string {
  const type = model.extensionType(task);
  const template = type ? model.metamodel.type(type)?.meta.choreographyBandLabel : undefined;
  if (typeof template !== 'string') return DEFAULT_PRESENTER;
  const wired = wiredIn(model, task)?.attributes ?? {};
  const label = template.replace(/<(\w+)>/g, (_match, name: string) => {
    const value = name in wired ? wired[name] : model.attribute(task, name);
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  }).trim();
  return label || DEFAULT_PRESENTER;
}

/** A runner plays such a pool: each message sent to it is one hand-off, and its answer comes back. */
export function isAnsweringPool(model: StudyModel, participant: Element | undefined): boolean {
  if (!participant || !model.isA(participant, BPMN.Participant) || participant.processRef !== undefined) return false;
  const type = model.extensionType(participant);
  if (!type || !model.metamodel.has(type) || !model.metamodel.isA(type, STUDYFLOW.Actor)) return false;
  const kind = model.attributeOrDefault(participant, 'actorType');
  const implementation = model.attribute(participant, 'implementation');
  return (typeof kind === 'string' && kind !== 'human') || (typeof implementation === 'string' && implementation.trim() !== '');
}

export function bandsOf(model: StudyModel, task: Element): { top: string; bottom: string; initiator: 'top' | 'bottom' } {
  const name = (participant: Element | undefined): string | undefined => (typeof participant?.name === 'string' && participant.name ? participant.name : undefined);
  if (isTypedChoreography(model, task)) return { top: presenterIn(model, task), bottom: name(actorIn(model, task)) ?? DEFAULT_BOTTOM, initiator: 'top' };
  const [top, bottom] = participantsOf(model, task);
  const initiating = idOf(task.initiatingParticipantRef);
  return {
    top: name(top) ?? DEFAULT_TOP,
    bottom: name(bottom) ?? DEFAULT_BOTTOM,
    initiator: initiating && bottom && initiating === bottom.id && bottom !== top ? 'bottom' : 'top',
  };
}

/**
 * An enclosing `bpmn:Choreography` is a collaboration in BPMN. One made here has no drawing: the canvas draws its actors
 * as collapsed pools once it reads the study.
 */
function participantHolderIn(model: StudyModel, task: Element, ids: Ids): Element {
  for (let at = model.parentOf(task); at; at = model.parentOf(at)) if (model.isA(at, BPMN.Collaboration)) return at;
  const existing = model.study.roots.find((root) => model.isA(root, BPMN.Collaboration));
  if (existing) return existing;
  const made: Element = { type: BPMN.Collaboration, id: ids.next('Collaboration_'), participants: [] };
  model.study.roots.push(made);
  return made;
}

export function mintParticipantIn(model: StudyModel, task: Element, name: string, ids: Ids): Element {
  const holder = participantHolderIn(model, task, ids);
  const participant: Element = { type: BPMN.Participant, id: ids.next('Participant_'), name };
  holder.participants = [...(Array.isArray(holder.participants) ? holder.participants : []), participant];
  model.reindex();
  return participant;
}

/** A typed task gets one actor for both bands and no initiator, since the presenting side is the task itself. */
export function ensureParticipantsIn(model: StudyModel, task: Element, ids: Ids): [Element, Element] {
  const list = participantsOf(model, task);
  if (isTypedChoreography(model, task)) {
    if (list.length >= 1) {
      const actor = actorIn(model, task)!;
      return [actor, actor];
    }
    const actor = mintParticipantIn(model, task, 'Participant', ids);
    task.participantRef = [actor.id!];
    delete task.initiatingParticipantRef;
    return [actor, actor];
  }
  if (list.length >= 2) return [list[0], list[1]];
  const top = list[0] ?? mintParticipantIn(model, task, DEFAULT_TOP, ids);
  const bottom = list[1] ?? mintParticipantIn(model, task, DEFAULT_BOTTOM, ids);
  task.participantRef = [top.id!, bottom.id!];
  task.initiatingParticipantRef ??= top.id!;
  return [top, bottom];
}

/** None of these carries over when a choreography is read as a process. */
const CHOREOGRAPHY_OWN = new Set(['type', 'id', 'participants', 'messageFlows', 'isExecutable']);

/** For another tool's file: its tasks become exchanges in a process, their participants held by a poolless collaboration. */
export function choreographyToProcessIn(model: StudyModel): void {
  const { roots } = model.study;
  const choreography = roots.find((root) => model.host(root) === BPMN.Choreography);
  if (!choreography) return;

  const declared = model.metamodel.descriptor(BPMN.Process).propertiesByName;
  const read: Element = { type: BPMN.Process, id: choreography.id, isExecutable: false };
  for (const [key, value] of Object.entries(choreography)) {
    if (!CHOREOGRAPHY_OWN.has(key) && (declared[key] || key.includes(':'))) read[key] = value;
  }
  // A Study the choreography carried types the process, as it would have typed a process read as one.
  const process = foldTyped(model.metamodel, read);
  // A study is a process: the choreography's message flows go with its root, and each task keeps its bands.
  for (const element of Array.isArray(process.flowElements) ? process.flowElements : []) {
    if (isElement(element) && model.host(element) === BPMN.ChoreographyTask) delete element.messageFlowRef;
  }

  roots.splice(roots.indexOf(choreography), 1, process);
  // A participant is no root element: the ones left need a collaboration to be held by, which draws no pool.
  const participants = Array.isArray(choreography.participants) ? choreography.participants : [];
  if (participants.length > 0) {
    const taken = new Set(roots.map((root) => root.id));
    let id = `${choreography.id}_participants`;
    for (let n = 2; taken.has(id); n++) id = `${choreography.id}_participants_${n}`;
    roots.push({ type: BPMN.Collaboration, id, participants });
  }
  model.reindex();
}

/** A plane naming a collaboration with no pool draws the process's flow, so it is made to name the root the study
 * is. */
export function headlessPlaneToProcessIn(model: StudyModel): void {
  const diagram = model.study.diagram?.[0];
  const plane = isMapping(diagram) && isMapping(diagram.plane) ? diagram.plane : undefined;
  const named = model.get(typeof plane?.bpmnElement === 'string' ? plane.bpmnElement : undefined);
  const root = model.primaryRoot();
  if (!plane || !named || !isHeadlessCollaboration(named) || !root?.id || root === named) return;
  plane.bpmnElement = root.id;
}

/** A black box has no process but is drawn; an actor only a band names, in a file not drawn yet, is no pool. */
export function isPool(model: StudyModel, participant: Element | undefined): boolean {
  return Boolean(participant?.processRef) || Boolean(participant?.id && participant.id in model.study.layout);
}

/** Replaces a drawn pool on the band, which must keep its name. */
export function nameNewActor(model: StudyModel, task: Element, ids: Ids, name: string): void {
  selectBandParticipant(model, task, ids, 'bottom', mintParticipantIn(model, task, name, ids));
}

const refsOf = (element: Element): string[] => (Array.isArray(element.participantRef) ? element.participantRef.map(idOf).filter((id): id is string => !!id) : []);

/** A drawn pool is the canvas's to keep or take away. */
function dropIfOrphan(model: StudyModel, task: Element, participant: Element | undefined): void {
  if (!participant || isPool(model, participant)) return;
  if ([...model.all()].some((element) => element !== task && refsOf(element).includes(participant.id!))) return;
  const holder = model.parentOf(participant);
  if (!holder || !Array.isArray(holder.participants)) return;
  holder.participants = holder.participants.filter((held) => held !== participant);
  model.reindex();
}

export function swapChoreographyInitiator(model: StudyModel, task: Element, ids: Ids): void {
  const [top, bottom] = ensureParticipantsIn(model, task, ids);
  task.initiatingParticipantRef = idOf(task.initiatingParticipantRef) === top.id ? bottom.id! : top.id!;
}

/* --- Choosing who takes a band, and what kind of actor that is --- */

/** From a participant type's `meta.actorKind`: an enum attribute's name (a kind per literal), or the type's one kind. */
export type ParticipantKind = {
  /** The picker's value: the literal's, or the type's name. */
  id: string;
  label: string;
  type: string;
  /** Set when the type has more than one kind. */
  attribute?: string;
  value?: string;
};

export function participantKinds(catalog: TypeCatalog): ParticipantKind[] {
  return catalog.allTypes().flatMap((type) => {
    const key = type.meta?.actorKind;
    if (typeof key !== 'string' || type.isAbstract || type.bpmnType !== BPMN.Participant) return [];
    const attribute = type.attributes.find((spec) => spec.ns.localName === key);
    const literals = attribute ? catalog.enumOf(attribute.type, type.ns.prefix)?.literals : undefined;
    if (!literals) return [{ id: type.name, label: key, type: type.name }];
    return literals.map((literal) => ({
      id: String(literal.value), label: literal.name, type: type.name, attribute: key, value: String(literal.value),
    }));
  });
}

/** Pools open or closed, and actors only a band names. */
export function listParticipants(model: StudyModel): Element[] {
  return model.study.roots
    .filter((root) => model.isA(root, BPMN.Collaboration))
    .flatMap((holder) => elementsIn(holder.participants));
}

const typingsOf = (model: StudyModel, participant: Element): Element[] =>
  [...(model.host(participant) !== participant.type ? [participant] : []), ...model.entries(participant)];

/** Among its type's kinds, the one its attribute picks, by default when unset. */
export function participantKind(model: StudyModel, participant: Element | undefined): ParticipantKind | undefined {
  if (!participant) return undefined;
  const kinds = participantKinds(model.metamodel.catalog);
  for (const typed of typingsOf(model, participant)) {
    const ofType = kinds.filter((kind) => kind.type.toLowerCase() === typed.type.toLowerCase());
    if (ofType.length === 0) continue;
    const attribute = ofType[0].attribute;
    if (!attribute) return ofType[0];
    const value = String(model.attributeOrDefault(participant, attribute) ?? '');
    return ofType.find((kind) => kind.value === value) ?? ofType[0];
  }
  return undefined;
}

function untype(model: StudyModel, participant: Element): void {
  const typed = model.typedEntry(participant);
  if (typed) {
    for (const key of Object.keys(typed)) if (key !== 'type') delete participant[key];
    participant.type = model.host(participant);
  }
  delete participant.extensionElements;
}

/** `''` untypes it. */
export function setParticipantKind(model: StudyModel, participant: Element | undefined, id: string): void {
  if (!participant || (participantKind(model, participant)?.id ?? '') === id) return;
  if (!id) {
    untype(model, participant);
    return;
  }
  const kind = participantKinds(model.metamodel.catalog).find((candidate) => candidate.id === id);
  if (!kind) return;
  const current = typingsOf(model, participant).find((typed) => typed.type.toLowerCase() === kind.type.toLowerCase());
  if (current && kind.attribute) { // the same type, another of its kinds
    current[kind.attribute] = kind.value!;
    return;
  }
  untype(model, participant);
  participant.extensionElements = [{ type: kind.type, ...(kind.attribute ? { [kind.attribute]: kind.value! } : {}) }];
}

/**
 * `null` clears the band: a typed task falls back to the pool it sits in, a plain task gets a fresh placeholder. The
 * initiator follows a replaced band.
 */
export function selectBandParticipant(model: StudyModel, task: Element, ids: Ids, band: 'top' | 'bottom', participant: Element | null): void {
  if (isTypedChoreography(model, task)) {
    const replaced = actorIn(model, task);
    if (replaced?.id === participant?.id) return;
    task.participantRef = participant ? [participant.id!] : [];
    delete task.initiatingParticipantRef;
    dropIfOrphan(model, task, replaced);
    return;
  }
  const [top, bottom] = ensureParticipantsIn(model, task, ids);
  const replaced = band === 'top' ? top : bottom;
  if (replaced.id === participant?.id) return;
  const next = participant ?? mintParticipantIn(model, task, band === 'top' ? DEFAULT_TOP : DEFAULT_BOTTOM, ids);
  task.participantRef = band === 'top' ? [next.id!, bottom.id!] : [top.id!, next.id!];
  if (idOf(task.initiatingParticipantRef) === replaced.id) task.initiatingParticipantRef = next.id!;
  dropIfOrphan(model, task, replaced);
}

/** A `name` renames the band's participant, but a drawn pool on a typed task keeps its name: a new actor takes the band. */
export type BandChange = { participant: string } | { name: string } | null;

/**
 * Mints the participants the task lacks and drops one that took only this band; throws on a participant or kind that
 * does not exist.
 */
export function setBandsIn(model: StudyModel, task: Element, ids: Ids, change: { top?: BandChange; bottom?: BandChange; initiator?: 'top' | 'bottom'; kinds?: { top?: string; bottom?: string } }): void {
  for (const band of ['top', 'bottom'] as const) {
    const wanted = change[band];
    if (wanted === undefined) continue;
    if (wanted === null) {
      selectBandParticipant(model, task, ids, band, null);
    } else if ('participant' in wanted) {
      const participant = model.get(wanted.participant);
      if (!participant || model.host(participant) !== BPMN.Participant) throw new Error(`no participant '${wanted.participant}'`);
      selectBandParticipant(model, task, ids, band, participant);
    } else {
      const [top, bottom] = ensureParticipantsIn(model, task, ids);
      const participant = band === 'top' ? top : bottom;
      // A typed task's actor that is a drawn pool keeps its name: another name is a new actor for this task.
      if (isTypedChoreography(model, task) && isPool(model, participant)) nameNewActor(model, task, ids, wanted.name);
      else participant.name = wanted.name;
    }
  }
  if (change.initiator) {
    const [top, bottom] = ensureParticipantsIn(model, task, ids);
    task.initiatingParticipantRef = (change.initiator === 'bottom' ? bottom : top).id!;
  }
  for (const band of ['top', 'bottom'] as const) {
    const kind = change.kinds?.[band];
    if (kind === undefined) continue;
    if (kind && !participantKinds(model.metamodel.catalog).some((candidate) => candidate.id === kind)) throw new Error(`no participant kind '${kind}'`);
    const [top, bottom] = ensureParticipantsIn(model, task, ids);
    setParticipantKind(model, band === 'top' ? top : bottom, kind);
  }
}
