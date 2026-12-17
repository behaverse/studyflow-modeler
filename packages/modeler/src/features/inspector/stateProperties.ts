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

function structureOf(model: StudyModel, ref: unknown): string {
  const item = model.get(idOf(ref as never) ?? undefined);
  return typeof item?.structureRef === 'string' ? item.structureRef : '';
}

/** The `structureRef` of its message's item definition, '' when it names none. */
export function messageStructureOf(model: StudyModel, flow: Element): string {
  return structureOf(model, model.get(idOf(flow.messageRef) ?? undefined)?.itemRef);
}

/** Only these three may carry Properties in BPMN 2.0 (§10.3.1). */
function supportsStateProperties(model: StudyModel, element: Element): boolean {
  return model.isA(element, BPMN.Process) || model.isA(element, BPMN.Activity) || model.isA(element, BPMN.Event);
}

/** A pool stands for the process it references. */
export function scopeOf(model: StudyModel, element: Element): Element {
  return model.host(element) === BPMN.Participant ? model.get(idOf(element.processRef) ?? undefined) ?? element : element;
}

export function isScopeContainer(model: StudyModel, element: Element): boolean {
  const scope = scopeOf(model, element);
  return model.isA(scope, BPMN.Process) || model.isA(scope, BPMN.SubProcess);
}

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

/** Resolved outward through the containers (BPMN 2.0 §10.4.7); an inner declaration shadows an outer one of the same name. */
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

/** Ids are document-wide, so `taken` answers for the whole document. */
export function nextPropertyId(taken: (id: string) => boolean, prefix = 'Property'): string {
  for (let i = 1; ; i += 1) {
    const candidate = `${prefix}_${i}`;
    if (!taken(candidate)) return candidate;
  }
}

/** Root elements, each a value kept for all the study's participants. */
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

export function storeOf(model: StudyModel, reference: Element): Element | undefined {
  const store = model.isA(reference, BPMN.DataStoreReference) ? model.get(idOf(reference.dataStoreRef) ?? undefined) : undefined;
  return store && model.host(store) === BPMN.DataStore ? store : undefined;
}

/** The store a data store reference shows, as the inspector lists a value. */
export function storeFieldsOf(model: StudyModel, reference: Element): StateProperty | undefined {
  const store = storeOf(model, reference);
  return store && getDataStores(model).find(({ id }) => id === store.id);
}

/** A data store reference is captioned, and so named, by its store. */
export function namedBy(model: StudyModel, element: Element): Element {
  return storeOf(model, element) ?? element;
}

/** A process is shown on the canvas by the pool that stands for it, if one does; anything else by itself. */
export function shownBy(model: StudyModel, node: Element): Element {
  if (!model.isA(node, BPMN.Process)) return node;
  return listParticipants(model).find((pool) => idOf(pool.processRef) === String(node.id)) ?? node;
}

/** Where a link to a name a formula reads goes, and that element's name. */
export type NameShown = { id: string; label: string };

/** A property is shown by its scope, a value wired into a sub-process by its Parameters; an inner name shadows an outer one. */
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
