/**
 * The study is its root, a process or the collaboration its pools sit in; drawing the first pool or deleting the last
 * hands it over.
 */
import { BPMN, STUDYFLOW } from '@core/constants';
import type { StudyModel } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { isElement, type Element, type Study, type Value } from '@core/model/types';
import { foldTyped } from '@core/model/yaml/read';

/** The keys a root keeps when the study passes on; its id is swapped instead. */
const KEPT_BY_ROOT = new Set(['id', 'artifacts', 'extensionElements']);

/** References and drawings follow. */
export function renameIds(model: StudyModel, renames: ReadonlyMap<string, string>): void {
  const renamed = (value: Value): Value => (typeof value === 'string' && renames.has(value) ? renames.get(value)! : value);
  const elements = [...model.all()];
  for (const element of elements) {
    for (const [key, value] of Object.entries(element)) {
      if (key === 'type' || key === 'id' || value === undefined || !model.propertyAt(element, key)?.isReference) continue;
      element[key] = Array.isArray(value) ? value.map(renamed) : renamed(value);
    }
  }
  for (const element of elements) if (typeof element.id === 'string' && renames.has(element.id)) element.id = renames.get(element.id);
  model.study.layout = Object.fromEntries(Object.entries(model.study.layout).map(([id, drawing]) => [renames.get(id) ?? id, drawing]));
  model.reindex();
}

/** Typed as one, or carried as an entry. */
function takeStudy(model: StudyModel, element: Element): Element | undefined {
  if (element.type === STUDYFLOW.Study) {
    const study = model.typedEntry(element)!;
    for (const key of Object.keys(study)) if (key !== 'type') delete element[key];
    element.type = model.host(element);
    return study;
  }
  const entries = Array.isArray(element.extensionElements) ? element.extensionElements : [];
  const study = entries.find((entry): entry is Element => isElement(entry) && entry.type === STUDYFLOW.Study);
  if (!study) return undefined;
  const rest = entries.filter((entry) => entry !== study);
  if (rest.length > 0) element.extensionElements = rest;
  else delete element.extensionElements;
  return study;
}

/** Folded into the element where the Study attaches to its kind (a process), else as an entry. */
function giveStudy(model: StudyModel, element: Element, study: Element): void {
  element.extensionElements = [...(Array.isArray(element.extensionElements) ? element.extensionElements : []), study];
  const folded = foldTyped(model.metamodel, element);
  if (folded === element) return;
  for (const key of Object.keys(element)) delete element[key];
  Object.assign(element, folded);
}

/**
 * `to` takes `from`'s id, shared properties and Study; `from` takes `freshId`. The run state's process entry follows the
 * process's id, since it holds the process's properties.
 */
export function handOverStudyIn(model: StudyModel, from: Element, to: Element, freshId: string): void {
  const process = model.host(from) === BPMN.Process ? from : to;
  const scope = process.id;
  const id = from.id;
  if (id) renameIds(model, new Map([[id, freshId], ...(to.id ? [[to.id, id] as [string, string]] : [])]));
  to.id = id ?? freshId;

  const shared = model.metamodel.descriptor(model.host(to)).propertiesByName;
  for (const { name } of model.metamodel.descriptor(model.host(from)).properties) {
    if (KEPT_BY_ROOT.has(name) || !shared[name] || from[name] === undefined) continue;
    to[name] = from[name];
    delete from[name];
  }
  const study = takeStudy(model, from);
  if (study) giveStudy(model, to, study);

  const state = model.study.state;
  if (state && scope && process.id && scope !== process.id && scope in state) {
    model.study.state = Object.fromEntries(Object.entries(state).map(([key, value]) => [key === scope ? process.id! : key, value]));
  }
  model.reindex();
}

/** A collaboration with no pool, only actors that take bands: it holds participants for the process and draws nothing. */
export function isHeadlessCollaboration(root: Element): boolean {
  return root.type === BPMN.Collaboration
    && !((root.participants as Value[] | undefined) ?? []).some((p) => isElement(p) && p.processRef !== undefined);
}

/** For a study whose drawing names none. */
export function inferredRoot(study: Study, metamodel: Metamodel): Element | undefined {
  for (const type of [BPMN.Collaboration, BPMN.Process, BPMN.Choreography]) {
    const root = study.roots.find((candidate) => metamodel.isA(metamodel.hostOf(candidate.type), type) && !isHeadlessCollaboration(candidate));
    if (root) return root;
  }
  return study.roots.find((root) => typeof root.id === 'string');
}
