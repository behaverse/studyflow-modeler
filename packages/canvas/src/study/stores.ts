/** Every data store reference shows a data store: placed, it gets one; its last one gone, the store goes with it. */

import { BPMN } from '@core/constants.ts';
import type { Element, StudyModel } from '@core/model/index.ts';
import { isReservedStateKey } from '@core/model/state.ts';
import { storeSpot } from '@core/model/stores.ts';

import type { IdGenerator } from '@canvas/study/ids.ts';
import { idsIn, mint, nameOf, refOf } from '@canvas/study/elements.ts';

export function isStoreReference(model: StudyModel, element: Element | undefined): boolean {
  return !!element && model.host(element) === BPMN.DataStoreReference;
}

/** The data store a reference shows, if it names one. */
export function storeOf(model: StudyModel, reference: Element | undefined): Element | undefined {
  const store = isStoreReference(model, reference) ? refOf(model, reference, 'dataStoreRef') : undefined;
  return store && model.host(store) === BPMN.DataStore ? store : undefined;
}

export function referencesTo(model: StudyModel, store: Element): Element[] {
  return [...model.all()].filter((element) => isStoreReference(model, element) && idsIn(element.dataStoreRef).includes(store.id!));
}

/** A store is cited by its name, so no two share one; a reference's own name, if any, becomes its store's. */
export function storeNamed(model: StudyModel, name: string): Element | undefined {
  return model.study.roots.find((root) => model.host(root) === BPMN.DataStore && (nameOf(root) || root.id) === name);
}

/** Why `store` cannot take `name`, if it cannot. */
export function storeNameRefused(model: StudyModel, store: Element, name: string): string | undefined {
  if (isReservedStateKey(name)) return `'${name}': a data store's name starting with _ is the runner's`;
  const other = name ? storeNamed(model, name) : undefined;
  return other && other !== store ? `a data store is named '${name}' already` : undefined;
}

/** A reference with none shows the store of its name, else a new one; its own name becomes the store's. */
export function giveStore(model: StudyModel, ids: IdGenerator, reference: Element): void {
  if (!isStoreReference(model, reference)) return;
  const shown = storeOf(model, reference);
  if (shown) return settleStores(model, [shown]);
  const name = nameOf(reference);
  delete reference.name;
  const store = (name && storeNamed(model, name)) || mint(BPMN.DataStore, { id: ids.next(BPMN.DataStore), ...(name ? { name } : {}) });
  reference.dataStoreRef = store.id!;
  if (!model.holderOf(store)) model.file(store, undefined);
  settleStores(model, [store]);
}

/** Those no reference shows go; the rest stand where the file writes each inside its one reference, if it has one. */
export function settleStores(model: StudyModel, stores: Iterable<Element>): void {
  const { roots } = model.study;
  for (const store of new Set(stores)) {
    if (!model.holderOf(store)) continue;
    const shown = referencesTo(model, store).length;
    if (shown === 0) model.unfile(store);
    if (shown !== 1) continue;
    roots.splice(roots.indexOf(store), 1);
    roots.splice(storeSpot(model.metamodel, roots, store), 0, store);
  }
}
