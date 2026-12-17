/**
 * BPMN never draws a data store: its references show it. One shown by a single reference is written inside it, when it
 * sits where the reader puts it back, right after the root drawing it, so the file stays a lossless spelling.
 */
import { BPMN } from '@core/constants';
import type { Metamodel } from '@core/model/metamodel';
import { isElement, listIn, type Element } from '@core/model/types';

const storeIdOf = (reference: Element): string | undefined => {
  const ref = reference.dataStoreRef;
  return typeof ref === 'string' ? ref : isElement(ref) && typeof ref.id === 'string' ? ref.id : undefined;
};

/** As the reader meets them: depth first, in the order listed. */
function referencesIn(metamodel: Metamodel, root: Element): Element[] {
  const found: Element[] = [];
  const visit = (holder: Element): void => {
    for (const child of listIn(holder.flowElements)) {
      if (!isElement(child)) continue;
      if (metamodel.isA(metamodel.hostOf(child.type), BPMN.DataStoreReference)) found.push(child);
      visit(child);
    }
  };
  visit(root);
  return found;
}

function shownOnce(metamodel: Metamodel, roots: readonly Element[]): (root: Element) => string[] {
  const count = new Map<string, number>();
  const byRoot = new Map(roots.map((root) => [root, referencesIn(metamodel, root).map(storeIdOf)]));
  for (const ids of byRoot.values()) for (const id of ids) if (id) count.set(id, (count.get(id) ?? 0) + 1);
  return (root) => (byRoot.get(root) ?? []).filter((id): id is string => !!id && count.get(id) === 1);
}

const isStore = (metamodel: Metamodel, element: Element | undefined): boolean => !!element && metamodel.hostOf(element.type) === BPMN.DataStore;

/** Each store written inside its one reference, by id: the run of them right after a root, in the order it draws them. */
export function foldedStores(metamodel: Metamodel, roots: readonly Element[]): Map<string, Element> {
  const once = shownOnce(metamodel, roots);
  const folded = new Map<string, Element>();
  roots.forEach((root, at) => {
    const order = once(root);
    let last = -1;
    for (let next = at + 1; next < roots.length; next += 1) {
      const index = isStore(metamodel, roots[next]) ? order.indexOf(String(roots[next].id)) : -1;
      if (index <= last) break;
      const reference = referencesIn(metamodel, root).find((candidate) => storeIdOf(candidate) === roots[next].id)!;
      folded.set(String(roots[next].id), reference);
      last = index;
    }
  });
  return folded;
}

/** Where among `roots`, which hold it not, `store` goes to be written inside its one reference; the end when none shows it once. */
export function storeSpot(metamodel: Metamodel, roots: readonly Element[], store: Element): number {
  const once = shownOnce(metamodel, roots);
  const at = roots.findIndex((root) => once(root).includes(String(store.id)));
  if (at < 0) return roots.length;
  const order = once(roots[at]);
  const own = order.indexOf(String(store.id));
  let spot = at + 1;
  let last = -1;
  while (spot < roots.length) {
    const index = isStore(metamodel, roots[spot]) ? order.indexOf(String(roots[spot].id)) : -1;
    if (index <= last || index > own) break;
    last = index;
    spot += 1;
  }
  return spot;
}
