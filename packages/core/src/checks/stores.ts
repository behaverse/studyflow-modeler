import { BPMN } from '@core/constants';
import type { Issue } from '@core/checks';
import { quoted } from '@core/checks/graph';
import { elementsIn, idOf, type Element, type StudyModel } from '@core/model/index';
import { isReservedStateKey } from '@core/model/state';

/**
 * A data store is cited by its name, so no other store, nor a process's property, may share it. A reference shows one,
 * and one no reference shows is drawn nowhere.
 */
export function checkStores(model: StudyModel): Issue[] {
  const issues: Issue[] = [];
  const named = new Map<string, Element>();
  const shown = new Set<string>();
  for (const reference of [...model.all()].filter((element) => model.isA(element, BPMN.DataStoreReference))) {
    const store = idOf(reference.dataStoreRef);
    if (store) shown.add(store);
    else issues.push({ severity: 'warning', elementId: reference.id, message: `data store reference ${quoted(reference)} shows no data store: each stands for the one it names` });
  }
  for (const store of model.study.roots.filter((root) => model.host(root) === BPMN.DataStore)) {
    if (!shown.has(String(store.id))) issues.push({ severity: 'warning', elementId: store.id, message: `data store ${quoted(store)} is drawn nowhere: draw a data store reference to it` });
    const name = String(store.name || store.id);
    const other = named.get(name);
    if (isReservedStateKey(name)) {
      issues.push({ severity: 'error', elementId: store.id, message: `data store ${quoted(store)}: a name starting with _ is the runner's` });
    } else if (other) {
      issues.push({ severity: 'error', elementId: store.id, message: `data stores "${other.id}" and "${store.id}" are both named '${name}', which then cites only one` });
    } else {
      named.set(name, store);
    }
  }
  for (const process of model.study.roots.filter((root) => model.host(root) === BPMN.Process)) {
    for (const property of elementsIn(process.properties)) {
      const store = named.get(String(property.name || property.id));
      if (store) {
        issues.push({ severity: 'warning', elementId: process.id, message: `${quoted(process)} declares a property named '${property.name || property.id}', which hides data store "${store.id}" inside it: rename one` });
      }
    }
  }
  return issues;
}
