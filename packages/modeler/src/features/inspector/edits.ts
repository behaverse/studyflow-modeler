/* Edits that take more than one of the study's verbs; each finds its element again by id in the model `study.revise` hands it. */
import type { Study } from '@canvas/index.ts';
import { BPMN } from '@core/constants';
import { idOf, isElement, type Element, type StudyModel, type Value } from '@core/model/index';
import { setItemSubjectIn, setMessageItemIn } from '@core/model/items';
import { isReservedStateKey } from '@core/model/state';
import { dataStoresOf, declaredProperties, nextPropertyId, scopeOf } from '@modeler/features/inspector/stateProperties';

/** One undo step; an empty value clears its attribute. */
export function setAttributes(study: Study, id: string, values: Record<string, unknown>): void {
  study.batch({ steps: Object.entries(values).map(([attribute, value]) => ({ tool: 'set', args: { id, attribute, value: value === '' || value === undefined ? null : value } })) });
}

/** Keeps the expression's language; an empty body removes it. */
function writeTransformation(association: Element, body: string): void {
  const expression = association.transformation;
  if (!body) delete association.transformation;
  else if (isElement(expression)) expression.body = body;
  else association.transformation = body;
}

/** Committed on blur, so the stored expression is the trimmed one. */
export function setTransformation(study: Study, id: string, body: string): void {
  study.revise(id, (association) => writeTransformation(association, body.trim()), 'transformation');
}

/** `null` removes the loop; an `undefined` property or an empty condition clears that property. */
export function setLoop(study: Study, element: Element, loopType: string | null, properties: Record<string, unknown> = {}): void {
  const existing = element.loopCharacteristics;
  const same = loopType && isElement(existing) && existing.type === loopType;
  study.revise(String(element.id), (activity) => {
    if (!loopType) {
      delete activity.loopCharacteristics;
      return;
    }
    const current = activity.loopCharacteristics;
    const loop: Element = isElement(current) && current.type === loopType ? current : { type: loopType };
    for (const [name, value] of Object.entries(properties)) {
      if (value === undefined || (name === 'loopCondition' && value === '')) delete loop[name];
      else loop[name] = value as Value;
    }
    activity.loopCharacteristics = loop;
  // Typing into a field of the loop it has is one step; a change of kind is a step of its own.
  }, same && Object.keys(properties).length > 0 ? `loop:${Object.keys(properties).sort().join(',')}` : undefined);
}

/** An edit of a scope's properties or of the study's data stores. */
export type ListEdit =
  | { action: 'add' }
  | { action: 'remove'; id: string }
  | { action: 'rename'; id: string; name: string }
  | { action: 'retype'; id: string; itemType: string };

const freeId = (model: StudyModel, prefix?: string) => nextPropertyId((candidate) => model.get(candidate) !== undefined, prefix);

/** A `_` name is the runner's, so that rename is refused. */
export function editProperties(study: Study, element: string, edit: ListEdit): void {
  study.revise(element, (scope, model, ids) => {
    const holder = scopeOf(model, scope);
    const list = Array.isArray(holder.properties) ? holder.properties : [];
    if (edit.action === 'add') {
      holder.properties = [...list, { type: BPMN.Property, id: ids.free(freeId(model)), name: '' }];
      return;
    }
    const target = declaredProperties(model, scope).find((property) => property.id === edit.id);
    if (!target) return;
    if (edit.action === 'remove') holder.properties = list.filter((property) => property !== target);
    else if (edit.action === 'rename') { if (!isReservedStateKey(edit.name)) target.name = edit.name; }
    else setItemSubjectIn(model, ids, target, edit.itemType);
  }, edit.action === 'rename' ? `property:${edit.id}` : undefined);
}

/** Removing a store leaves the references that showed it naming none. */
export function editDataStores(study: Study, edit: ListEdit): void {
  study.revise(study.root.id, (_root, model, ids) => {
    if (edit.action === 'add') {
      model.study.roots.push({ type: BPMN.DataStore, id: freeId(model, 'DataStore'), name: '' });
      return;
    }
    const store = dataStoresOf(model).find((candidate) => candidate.id === edit.id);
    if (!store) return;
    if (edit.action === 'remove') {
      model.study.roots = model.study.roots.filter((root) => root !== store);
      for (const reference of model.all()) if (idOf(reference.dataStoreRef) === store.id) delete reference.dataStoreRef;
    } else if (edit.action === 'rename') { if (!isReservedStateKey(edit.name)) store.name = edit.name; }
    else setItemSubjectIn(model, ids, store, edit.itemType);
  }, edit.action === 'rename' ? `store:${edit.id}` : undefined);
}

/** Declares a store named `name` if the study has none; '' points the reference at none. */
export function setDataStore(study: Study, id: string, name: string): void {
  const wanted = name.trim();
  if (isReservedStateKey(wanted)) return;
  study.revise(id, (reference, model) => {
    if (!wanted) {
      delete reference.dataStoreRef;
      return;
    }
    let store = dataStoresOf(model).find((candidate) => (candidate.name || candidate.id) === wanted);
    if (!store) {
      store = { type: BPMN.DataStore, id: freeId(model, 'DataStore'), name: wanted };
      model.study.roots.push(store);
    }
    reference.dataStoreRef = store.id!;
  });
}

/** Sets what the message flow `id` carries, as an item definition's `structureRef`; '' carries none. */
export function setMessage(study: Study, id: string, structureRef: string): void {
  study.revise(id, (flow, model, ids) => setMessageItemIn(model, ids, flow, structureRef.trim()));
}

export type Direction = 'input' | 'output';

/** `dataId`: a property in scope, data drawn on the canvas, or a data store the study declares. */
export type BindingEdit =
  | { action: 'bind'; dataId: string }
  | { action: 'unbind'; associationId: string }
  | { action: 'set-binding'; associationId: string; value: string };

const LIST = { input: 'dataInputAssociations', output: 'dataOutputAssociations' } as const;
const ASSOCIATION = { input: BPMN.DataInputAssociation, output: BPMN.DataOutputAssociation } as const;

function findPropertyInScope(model: StudyModel, element: Element, propertyId: string): Element | undefined {
  for (let node: Element | undefined = element; node; node = model.parentOf(node)) {
    const hit = (Array.isArray(node.properties) ? node.properties : [])
      .find((p): p is Element => isElement(p) && model.host(p) === BPMN.Property && p.id === propertyId);
    if (hit) return hit;
  }
  return undefined;
}

const ends = (direction: Direction, step: string, data: string) => (direction === 'input' ? { from: data, to: step } : { from: step, to: data });

/** A step reaches a store only through a reference, so one is drawn and joined to the step in one edit. */
function bindStore(study: Study, step: string, direction: Direction, storeId: string): void {
  const reference = { type: BPMN.DataStoreReference, attributes: { dataStoreRef: storeId } };
  if (direction === 'output') {
    study.append({ from: step, ...reference });
    return;
  }
  const id = nextPropertyId((candidate) => study.element(candidate) !== undefined, 'DataStoreReference');
  study.batch({
    steps: [
      { tool: 'add', args: { id, into: study.get(step)?.parent ?? study.root.id, ...reference } },
      { tool: 'connect', args: ends(direction, step, id) },
    ],
  });
}

export function editDataBinding(study: Study, step: string, direction: Direction, edit: BindingEdit): void {
  const listName = LIST[direction];
  if (edit.action === 'bind') {
    const data = study.element(edit.dataId);
    if (!data) return;
    const type = study.model.host(data);
    if (type === BPMN.DataStore) return bindStore(study, step, direction, edit.dataId);
    if (type !== BPMN.Property) {
      study.connect(ends(direction, step, edit.dataId));
      return;
    }
  }
  // A drawn association goes as it does from the canvas, its line with it.
  if (edit.action === 'unbind' && study.get(edit.associationId)?.kind === 'edge') {
    study.remove({ ids: [edit.associationId] });
    return;
  }

  study.revise(step, (element, model, ids) => {
    const existing = (Array.isArray(element[listName]) ? element[listName] as Value[] : []).filter(isElement);
    if (edit.action === 'bind') {
      const property = findPropertyInScope(model, element, edit.dataId);
      if (!property) return;
      element[listName] = [...existing, {
        type: ASSOCIATION[direction],
        id: ids.free(`${direction === 'input' ? 'DataInput' : 'DataOutput'}_${edit.dataId}`),
        ...(direction === 'input' ? { sourceRef: [property.id!] } : { targetRef: property.id! }),
      }];
      return;
    }
    const target = existing.find((a) => a.id === edit.associationId);
    if (!target) return;
    if (edit.action === 'unbind') element[listName] = existing.filter((a) => a !== target);
    // Written on every keystroke of a controlled field: stored as typed, or a space would vanish as it is typed.
    else writeTransformation(target, edit.value);
  }, edit.action === 'set-binding' ? `binding:${edit.associationId}` : undefined);
}
