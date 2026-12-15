/**
 * A placeholder resolves against the run state, else the value the file declares (docs/reference.qmd, "Run state"). A
 * container's entry is read inside it, a data store's everywhere.
 */
import { BPMN } from '@core/constants';
import { literal } from '@core/engine/graph';
import { isElement, type Element, type StudyModel } from '@core/model/index';
import { wiredPropertiesIn } from '@core/model/parameters';
import { DRAWN_PLACEHOLDER, drawnValue } from '@core/placeholder';

/** Each element's entry by id, and the runner's own under {@link META_KEY}. */
export type StateTree = Record<string, any>;

/** The one runner-owned key: `state._meta.<quantity>.<element_id>` (`reached`, `instance`). */
export const META_KEY = '_meta';

/** The runner's own; an author cannot declare a property so named. */
export function isReservedStateKey(name: string): boolean {
  return name.startsWith('_');
}


/** The runner counter a lone name may cite: how often a token reached the element citing it. */
const REACHED = 'reached';

function lookup(node: unknown, keys: string[]): unknown {
  if (keys.length === 0) return undefined;
  let current: any = node;
  for (const key of keys) {
    if (current === null || typeof current !== 'object') return undefined;
    current = current[key];
  }
  return current;
}

/**
 * A property's initial `value`, or a key of the Parameters wired into a sub-process. Parameters wired into a task set
 * the task and declare nothing.
 */
function declaredOn(model: StudyModel, scope: Element, name: string): unknown {
  const property = (Array.isArray(scope.properties) ? scope.properties : []).find((p) => isElement(p) && (p.name || p.id) === name);
  if (isElement(property)) return literal(property.value);
  if (!model.isA(scope, BPMN.SubProcess)) return undefined;
  return wiredPropertiesIn(model, scope).find((wired) => wired.name === name)?.value;
}

export function storeNamed(model: StudyModel, name: string): Element | undefined {
  const stores = model.study.roots.filter((root) => model.host(root) === BPMN.DataStore);
  return stores.find((store) => (store.name || store.id) === name) ?? stores.find((store) => store.id === name);
}

/** Innermost first, then the data store's. A condition there reads this value before any run writes it. */
export function declaredIn(model: StudyModel, elementId: string, name: string): unknown {
  for (let scope = model.get(elementId); scope; scope = model.parentOf(scope)) {
    const value = declaredOn(model, scope, name);
    if (value !== undefined) return value;
  }
  const store = storeNamed(model, name);
  return store ? literal(store.value) : undefined;
}

/**
 * Each scope as the run left it, else as declared, so a label shows a threshold before any run. A lone `{reached}` is
 * the element's own count.
 */
export function resolveStateIn(model: StudyModel, elementId: string, path: string): unknown {
  const keys = path.split('.').map((key) => key.trim()).filter(Boolean);
  if (keys.length === 0) return undefined;
  const tree: Record<string, any> = model.study.state ?? {};
  if (keys[0] === 'state') return lookup(tree, keys.slice(1));
  for (let scope = model.get(elementId); scope; scope = model.parentOf(scope)) {
    if (typeof scope.id !== 'string') continue;
    const run = lookup(tree, [scope.id, ...keys]);
    if (run !== undefined) return run;
    const declared = declaredOn(model, scope, keys[0]);
    const value = keys.length === 1 ? declared : lookup(declared, keys.slice(1));
    if (value !== undefined) return value;
  }
  const store = storeNamed(model, keys[0]);
  if (store?.id) {
    const kept = store.id in tree ? tree[store.id] : literal(store.value);
    const value = keys.length === 1 ? kept : lookup(kept, keys.slice(1));
    if (value !== undefined) return value;
  }
  return keys.length === 1 && keys[0] === REACHED ? tree[META_KEY]?.[REACHED]?.[elementId] ?? 0 : undefined;
}

/** A placeholder that does not resolve stays as written. */
export function resolvePlaceholdersIn(model: StudyModel, text: string, elementId: string): string {
  if (!text.includes('{')) return text;
  return text.replace(DRAWN_PLACEHOLDER, (match, path: string, percent: string | undefined) =>
    drawnValue(resolveStateIn(model, elementId, path), !!percent) ?? match);
}
