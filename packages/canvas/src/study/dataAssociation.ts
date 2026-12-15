/** A data association is filed on its activity, never in a container; core's `document/io-specification.ts` rules its two forms. */

import { IdGenerator } from '@canvas/study/ids.ts';
import { addRef, dropRef, idsIn, listOf, mint, nameOf, setRef } from '@canvas/study/elements.ts';
import type { SceneNode } from '@canvas/study/scene.ts';
import { BPMN } from '@core/constants.ts';
import { isDataShape } from '@core/document/outline.ts';
import { associationPropertyFor, type DataAssociationDirection } from '@core/element/index.ts';
import { isElement, type Element, type StudyModel } from '@core/model/index.ts';

/** The two ends of a data association, sorted into their BPMN roles. */
export interface DataAssociationEnds {
  data: SceneNode;
  /** The activity (or event) the association hangs off. */
  activity: SceneNode;
  direction: DataAssociationDirection;
}

/**
 * The data shape's end decides the direction; `undefined` unless the other end may own it (an activity both, a throw
 * event input, a catch event output).
 */
export function dataAssociationEnds(
  model: StudyModel,
  source: SceneNode | undefined,
  target: SceneNode | undefined,
): DataAssociationEnds | undefined {
  if (!source || !target || source === target) return undefined;
  const sourceIsData = isDataShape(source.type);
  const targetIsData = isDataShape(target.type);
  if (sourceIsData === targetIsData) return undefined;
  const ends: DataAssociationEnds = sourceIsData
    ? { data: source, activity: target, direction: 'input' }
    : { data: target, activity: source, direction: 'output' };
  return model.property(ends.activity.element, associationPropertyFor(ends.direction)) ? ends : undefined;
}

export function activityOf(model: StudyModel, association: Element): Element | undefined {
  const parent = model.parentOf(association);
  return parent && !isDataShape(model.host(parent)) ? parent : undefined;
}

/** With an `ioSpecification` the slot end is minted too, else the association is half a declaration; `sourceRef` is a list. */
export function wireDataAssociation(
  model: StudyModel,
  association: Element,
  ends: DataAssociationEnds,
  ids: IdGenerator,
): void {
  const activity = ends.activity.element;
  const data = ends.data.element;
  const io = ioSpecificationOf(activity);

  if (ends.direction === 'input') {
    setRef(model, association, 'sourceRef', data);
    // With no `ioSpecification` the target slot stays unset: the compact form, which core's
    // `expandIoSpecification` fills in on the way out to standard BPMN.
    if (io) setRef(model, association, 'targetRef', mintDataInput(model, io, activity, data, ids));
  } else {
    setRef(model, association, 'targetRef', data);
    if (io) setRef(model, association, 'sourceRef', mintDataOutput(model, io, activity, ids));
  }

  model.file(association, activity, associationPropertyFor(ends.direction));
}

/** Gives back its slot, and an emptied `ioSpecification`, so a stray slot never blocks inlining; call it while still wired. */
export function pruneDataAssociation(model: StudyModel, association: Element, activity: Element | undefined): void {
  if (!activity) return;
  const io = ioSpecificationOf(activity);
  if (!io) return;

  const declarations = [...idsIn(association.targetRef), ...idsIn(association.sourceRef)]
    .map((id) => model.get(id))
    .filter((ref): ref is Element => !!ref && (ref.type === BPMN.DataInput || ref.type === BPMN.DataOutput));

  for (const declaration of declarations) {
    if (isStillDeclared(activity, declaration, association)) continue;
    for (const set of listOf(io, 'inputSets')) dropRef(set, 'dataInputRefs', declaration);
    for (const set of listOf(io, 'outputSets')) dropRef(set, 'dataOutputRefs', declaration);
    model.unfile(declaration);
  }

  if (listOf(io, 'dataInputs').length > 0) return;
  if (listOf(io, 'dataOutputs').length > 0) return;
  // An `ioSpecification` declaring nothing is noise the compact form has no room for; core's inlining drops it too.
  model.unfile(io);
}

// --- internals ---------------------------------------------------------------

function ioSpecificationOf(activity: Element): Element | undefined {
  return isElement(activity.ioSpecification) ? activity.ioSpecification : undefined;
}

function isStillDeclared(activity: Element, declaration: Element, exclude: Element): boolean {
  for (const direction of ['input', 'output'] as const) {
    for (const association of listOf(activity, associationPropertyFor(direction))) {
      if (association === exclude) continue;
      if ([...idsIn(association.sourceRef), ...idsIn(association.targetRef)].includes(declaration.id!)) return true;
    }
  }
  // A multi-instance marker may bind the same slot (`@core/document/io-specification.ts`
  // refuses to inline an activity whose `loopCharacteristics` reference it).
  const loop = activity.loopCharacteristics;
  if (!isElement(loop)) return false;
  return ['loopDataInputRef', 'loopDataOutputRef', 'inputDataItem', 'outputDataItem']
    .some((name) => idsIn(loop[name]).includes(declaration.id!));
}

function uniqueId(ids: IdGenerator, base: string): string {
  if (ids.assigned(base)) return ids.nextPrefixed(`${base}_`);
  ids.claim(base);
  return base;
}

/** An io slot's id slug, as core's `dataInputId` (`@core/model/spelling.ts`) writes it. */
function idSlug(name: string): string {
  return name.replace(/[^A-Za-z0-9_]+/g, '_');
}

/** Named after the data it is fed from, with the id core's `expandIoSpecification` would give it. */
function mintDataInput(model: StudyModel, io: Element, activity: Element, data: Element, ids: IdGenerator): Element {
  const name = nameOf(data) || data.id || 'input';
  const dataInput = mint(BPMN.DataInput, { id: uniqueId(ids, `${activityId(activity)}_in_${idSlug(name)}`), name });
  model.file(dataInput, io, 'dataInputs');
  addRef(setOf(model, io, 'inputSets', activity, ids), 'dataInputRefs', dataInput);
  return dataInput;
}

/** Core folds every implicit output of an activity onto one `result` slot, so an existing one is reused. */
function mintDataOutput(model: StudyModel, io: Element, activity: Element, ids: IdGenerator): Element {
  const existing = listOf(io, 'dataOutputs').find((out) => nameOf(out) === 'result');
  if (existing) {
    addRef(setOf(model, io, 'outputSets', activity, ids), 'dataOutputRefs', existing);
    return existing;
  }
  const dataOutput = mint(BPMN.DataOutput, { id: uniqueId(ids, `${activityId(activity)}_result`), name: 'result' });
  model.file(dataOutput, io, 'dataOutputs');
  addRef(setOf(model, io, 'outputSets', activity, ids), 'dataOutputRefs', dataOutput);
  return dataOutput;
}

function setOf(model: StudyModel, io: Element, property: 'inputSets' | 'outputSets', activity: Element, ids: IdGenerator): Element {
  const existing = listOf(io, property)[0];
  if (existing) return existing;
  const suffix = property === 'inputSets' ? 'inputSet' : 'outputSet';
  const created = mint(property === 'inputSets' ? BPMN.InputSet : BPMN.OutputSet, { id: uniqueId(ids, `${activityId(activity)}_${suffix}`) });
  model.file(created, io, property);
  return created;
}

function activityId(activity: Element): string {
  return activity.id || 'activity';
}

