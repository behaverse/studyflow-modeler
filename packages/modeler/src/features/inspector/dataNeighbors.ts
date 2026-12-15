import type { Study } from '@canvas/index.ts';
import { BPMN } from '@core/constants';
import { isBpmnSubtypeOf } from '@core/notation';
import { idOf, isElement, type Element, type StudyModel, type Value } from '@core/model/index';
import { getDataStores, getPropertiesInScope, shownBy, storeOf } from '@modeler/features/inspector/stateProperties';

const DATA_BPMN_TYPES = [
  BPMN.DataObject,
  BPMN.DataObjectReference,
  BPMN.DataStoreReference,
  BPMN.DataInput,
  BPMN.DataOutput,
  BPMN.Property,
];

function isDataElement(model: StudyModel, element: Element): boolean {
  if (DATA_BPMN_TYPES.some((t) => model.isA(element, t))) return true;
  const bpmnType = model.metamodel.catalog.bpmnTypeOf(model.extensionType(element));
  return !!bpmnType && DATA_BPMN_TYPES.some((t) => isBpmnSubtypeOf(bpmnType, t));
}

const ownName = (element: Element | undefined): string | undefined => (typeof element?.name === 'string' && element.name) || undefined;

/** A data element's name, a data store reference with none its store's, as the canvas draws it; else its id. */
const nameOf = (model: StudyModel, element: Element): string | undefined => ownName(element) ?? ownName(storeOf(model, element)) ?? element.id;

/** BPMN's own name for each data element kind, most specific first. */
const KIND_LABELS: Array<[string, string]> = [
  [BPMN.Property, 'property'],
  [BPMN.DataStoreReference, 'data store'],
  [BPMN.DataStore, 'data store'],
  [BPMN.DataObjectReference, 'data object'],
  [BPMN.DataObject, 'data object'],
  [BPMN.DataInput, 'data input'],
  [BPMN.DataOutput, 'data output'],
];

function kindOf(model: StudyModel, element: Element): string {
  for (const [type, label] of KIND_LABELS) if (model.isA(element, type)) return label;
  return 'data';
}

export type DataNeighbor = {
  /** The id of what shows the data element, which a link to it goes to: itself, or for a property the scope that declares it. */
  at: string;
  name: string;
  /** The association's transformation body (`slot = selection`, each half optional); unset means the whole value flows. */
  binding?: string;
  kind: string;
  outerScope?: string;
  /** Its association's id, which an edit names it by; BPMN lets one go without. */
  associationId?: string;
};

type Direction = 'inputs' | 'outputs';

function containerOf(model: StudyModel, element: Element): Element | undefined {
  let node = model.parentOf(element);
  while (node && !model.isA(node, BPMN.Process) && !model.isA(node, BPMN.SubProcess)) node = model.parentOf(node);
  return node;
}

function outerScopeOf(model: StudyModel, element: Element, dataElement: Element): string | undefined {
  const owner = containerOf(model, dataElement);
  if (!owner || owner === containerOf(model, element)) return undefined;
  return nameOf(model, owner);
}

export function supportsDataAssociations(model: StudyModel, element: Element, direction: Direction): boolean {
  return !!model.property(element, direction === 'inputs' ? 'dataInputAssociations' : 'dataOutputAssociations');
}

const listIn = (value: Value | undefined): Value[] => (Array.isArray(value) ? value : value === undefined ? [] : [value]);

const associationsOf = (element: Element, direction: Direction): Element[] =>
  listIn(element[direction === 'inputs' ? 'dataInputAssociations' : 'dataOutputAssociations']).filter(isElement);

/** The data an association joins to its step. BPMN gives an input association many sources and an output one target. */
const endsOf = (model: StudyModel, association: Element, direction: Direction): Element[] =>
  listIn(direction === 'inputs' ? association.sourceRef : association.targetRef)
    .map((ref) => model.get(idOf(ref) ?? undefined))
    .filter((end): end is Element => !!end);

export function getInferredDataNeighbors(model: StudyModel, element: Element, direction: Direction): DataNeighbor[] {
  return associationsOf(element, direction).flatMap((association) => {
    const raw = isElement(association.transformation) ? association.transformation.body : association.transformation;
    const binding = (typeof raw === 'string' ? raw : undefined) || undefined;

    return endsOf(model, association, direction)
      .filter((end) => isDataElement(model, end) && !!nameOf(model, end))
      .map((end): DataNeighbor => ({
        at: String(shownBy(model, (model.isA(end, BPMN.Property) ? model.parentOf(end) : undefined) ?? end).id),
        name: nameOf(model, end)!,
        binding,
        kind: kindOf(model, end),
        outerScope: model.isA(end, BPMN.Property) ? undefined : outerScopeOf(model, element, end),
        associationId: association.id,
      }));
  });
}

/** A data element a step may read or write, as the picker lists it. */
export type BindableData = { id: string; label: string };

/**
 * What `element` may read or write and does not yet: the properties in scope, the data drawn in the containers around it
 * that the canvas lets it connect to, and the data stores the study declares that none of those shows.
 */
export function getBindableData(study: Study, element: Element, direction: Direction): BindableData[] {
  const { model } = study;
  const stepId = String(element.id);
  const offered: BindableData[] = [];
  // A data store is offered once, whichever reference shows it.
  const dataOf = (data: Element): string => String((storeOf(model, data) ?? data).id);
  const taken = new Set(associationsOf(element, direction).flatMap((association) => endsOf(model, association, direction)).map(dataOf));
  const offer = (data: string, id: string, name: string, scope?: string) => {
    if (taken.has(data)) return;
    taken.add(data);
    offered.push({ id, label: scope ? `${name} — ${scope}` : name });
  };

  for (const property of getPropertiesInScope(model, element)) {
    offer(property.id, property.id, property.name, property.own || property.ownerIsRoot ? undefined : property.ownerLabel);
  }
  const own = containerOf(model, element);
  for (let scope = own; scope; scope = containerOf(model, scope)) {
    for (const shape of listIn(scope.flowElements).filter(isElement)) {
      const id = String(shape.id);
      if (!isDataElement(model, shape)) continue;
      if (!study.can('connect', direction === 'inputs' ? { from: id, to: stepId } : { from: stepId, to: id }).ok) continue;
      offer(dataOf(shape), id, nameOf(model, shape)!, scope === own || model.isA(scope, BPMN.Process) ? undefined : nameOf(model, scope));
    }
  }
  for (const store of getDataStores(model)) offer(store.id, store.id, store.name || store.id);
  return offered;
}
