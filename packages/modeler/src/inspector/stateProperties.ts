import { BPMN, STUDYFLOW } from '@core/constants';
import { idOf, isElement, type Element, type StudyModel } from '@core/model/index';
import { listParticipants } from '@core/model/choreography';
import { wiredPropertiesIn } from '@core/model/parameters';

export type StateProperty = {
  id: string;
  name: string;
  /** `structureRef` of the referenced item definition, '' when untyped. */
  itemType: string;
};

function builtinItemTypes(model: StudyModel): string[] {
  return (model.metamodel.catalog.enumOf(STUDYFLOW.ItemTypeEnum)?.literals ?? [])
    .map((literal) => String(literal.value));
}

function getDeclaredItemTypes(model: StudyModel): string[] {
  const declared = model.study.roots
    .filter((root) => model.host(root) === BPMN.ItemDefinition)
    .map((root) => (typeof root.structureRef === 'string' ? root.structureRef.trim() : ''))
    .filter(Boolean);
  return [...new Set(declared)];
}

export function itemTypeOptions(model: StudyModel): string[] {
  const builtins = builtinItemTypes(model);
  const declared = getDeclaredItemTypes(model)
    .filter((type) => !builtins.includes(type))
    .sort((a, b) => a.localeCompare(b));
  return [...builtins, ...declared];
}

/** The `structureRef` of the item definition `ref` names, '' when it names none. */
function structureOf(model: StudyModel, ref: unknown): string {
  const item = model.get(idOf(ref as never) ?? undefined);
  return typeof item?.structureRef === 'string' ? item.structureRef : '';
}

/** The structure a message flow carries: the `structureRef` of its message's item definition, '' when it names none. */
export function messageStructureOf(model: StudyModel, flow: Element): string {
  return structureOf(model, model.get(idOf(flow.messageRef) ?? undefined)?.itemRef);
}

/** Only these three may carry Properties in BPMN 2.0 (§10.3.1). */
function supportsStateProperties(model: StudyModel, element: Element): boolean {
  return model.isA(element, BPMN.Process) || model.isA(element, BPMN.Activity) || model.isA(element, BPMN.Event);
}

/** The element whose `properties` an element declares: a pool stands for the process it references. */
export function scopeOf(model: StudyModel, element: Element): Element {
  return model.host(element) === BPMN.Participant ? model.get(idOf(element.processRef) ?? undefined) ?? element : element;
}

export function isScopeContainer(model: StudyModel, element: Element): boolean {
  const scope = scopeOf(model, element);
  return model.isA(scope, BPMN.Process) || model.isA(scope, BPMN.SubProcess);
}

/** The `bpmn:Property` elements an element declares. */
export function declaredProperties(model: StudyModel, element: Element): Element[] {
  const { properties } = scopeOf(model, element);
  return (Array.isArray(properties) ? properties : []).filter((p): p is Element => isElement(p) && model.host(p) === BPMN.Property);
}

export function getStateProperties(model: StudyModel, element: Element): StateProperty[] {
  return declaredProperties(model, element)
    .map((p) => ({
      id: String(p.id),
      name: typeof p.name === 'string' ? p.name : '',
      itemType: structureOf(model, p.itemSubjectRef),
    }));
}

export type ScopedProperty = StateProperty & {
  ownerId: string;
  ownerLabel: string;
  own: boolean;
  ownerIsRoot: boolean;
};

/** Every property an element may read or write, resolved outward through its containers (BPMN 2.0 §10.4.7); an inner declaration shadows an outer one of the same name. */
export function getPropertiesInScope(model: StudyModel, element: Element): ScopedProperty[] {
  const out: ScopedProperty[] = [];
  const seenNames = new Set<string>();

  let node: Element | undefined = scopeOf(model, element);
  let own = true;
  while (node) {
    if (supportsStateProperties(model, node)) {
      for (const property of getStateProperties(model, node)) {
        if (!property.name || seenNames.has(property.name)) continue;
        seenNames.add(property.name);
        out.push({
          ...property,
          ownerId: String(node.id),
          ownerLabel: (typeof node.name === 'string' && node.name) || String(node.id),
          own,
          ownerIsRoot: model.isA(node, BPMN.Process),
        });
      }
    }
    node = model.parentOf(node);
    own = false;
  }
  return out;
}

/** The first `<prefix>_N` no element holds: ids are document-wide, so `taken` answers for the whole document. */
export function nextPropertyId(taken: (id: string) => boolean, prefix = 'Property'): string {
  for (let i = 1; ; i += 1) {
    const candidate = `${prefix}_${i}`;
    if (!taken(candidate)) return candidate;
  }
}

/** The data stores the study declares: root elements, each one value it keeps for all its participants. */
export function dataStoresOf(model: StudyModel): Element[] {
  return model.study.roots.filter((root) => model.host(root) === BPMN.DataStore);
}

export function getDataStores(model: StudyModel): StateProperty[] {
  return dataStoresOf(model).map((store) => ({
    id: String(store.id),
    name: typeof store.name === 'string' ? store.name : '',
    itemType: structureOf(model, store.itemSubjectRef),
  }));
}

/** The data store a reference shows, if it names one. */
export function storeOf(model: StudyModel, reference: Element): Element | undefined {
  const store = model.get(idOf(reference.dataStoreRef) ?? undefined);
  return store && model.host(store) === BPMN.DataStore ? store : undefined;
}

/** The element that shows `node` on the canvas: itself, or for a process the pool that stands for it, if one does. */
export function shownBy(model: StudyModel, node: Element): Element {
  if (!model.isA(node, BPMN.Process)) return node;
  return listParticipants(model).find((pool) => idOf(pool.processRef) === String(node.id)) ?? node;
}

/** Where a name a formula reads is shown: the id a link to it goes to, and that element's name. */
export type NameShown = { id: string; label: string };

/**
 * What each name a formula on `element` may read stands for, by the element that shows it: a property, by the scope
 * that declares it (a process by the pool that stands for it), and a value the Parameters wired into a sub-process
 * set, by those Parameters. An inner scope's name shadows an outer one's.
 */
export function namesInScope(model: StudyModel, element: Element): Map<string, NameShown> {
  const names = new Map<string, NameShown>();
  const labelOf = (node: Element) => (typeof node.name === 'string' && node.name) || String(node.id);
  const add = (name: string, shown: Element) => {
    if (name && !names.has(name)) names.set(name, { id: String(shown.id), label: labelOf(shown) });
  };
  for (let node: Element | undefined = scopeOf(model, element); node; node = model.parentOf(node)) {
    if (supportsStateProperties(model, node)) for (const property of getStateProperties(model, node)) add(property.name, shownBy(model, node));
    if (isScopeContainer(model, node)) for (const { name, source } of wiredPropertiesIn(model, node)) add(name, source);
  }
  return names;
}
