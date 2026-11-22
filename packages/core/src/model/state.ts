/**
 * The run state a study carries (`state:`, docs/reference.qmd, "Run state"), and the `{name}` placeholders a view
 * resolves against it, or, where no run wrote one, against the value the file declares: keyed by element id, a
 * container's entry read by everything inside it, a data store's read everywhere.
 */
import { BPMN } from '@core/constants';
import { literal } from '@core/engine/graph';
import { isElement, type Element, type StudyModel } from '@core/model/index';
import { wiredPropertiesIn } from '@core/model/parameters';
import { DRAWN_PLACEHOLDER, drawnValue } from '@core/placeholder';

/** The run state: what each element's entry holds, by its id, and the runner's own under {@link META_KEY}. */
export type StateTree = Record<string, any>;

/** The one runner-owned key: `state._meta.<quantity>.<element_id>` (`reached`, `instance`). */
export const META_KEY = '_meta';

/** Keys starting with `_` are the runner's own; authors cannot declare properties with such names. */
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
 * The value `name` is declared with on `scope`, the state a run starts from: a property's initial `value`, or, on a
 * sub-process, a key of the Parameters wired into it, which the walk reads as a property of it. A Parameters object
 * wired into a task sets the task and declares nothing.
 */
function declaredOn(model: StudyModel, scope: Element, name: string): unknown {
  const property = (Array.isArray(scope.properties) ? scope.properties : []).find((p) => isElement(p) && (p.name || p.id) === name);
  if (isElement(property)) return literal(property.value);
  if (!model.isA(scope, BPMN.SubProcess)) return undefined;
  return wiredPropertiesIn(model, scope).find((wired) => wired.name === name)?.value;
}

/** The data store a name cites: the one so named, else the one with that id. */
export function storeNamed(model: StudyModel, name: string): Element | undefined {
  const stores = model.study.roots.filter((root) => model.host(root) === BPMN.DataStore);
  return stores.find((store) => (store.name || store.id) === name) ?? stores.find((store) => store.id === name);
}

/** The value `name` is declared with from `elementId` outward, the innermost declaration winning, then the data
 * store's; `undefined` when none declares one. A condition there reads this value before any run writes it. */
export function declaredIn(model: StudyModel, elementId: string, name: string): unknown {
  for (let scope = model.get(elementId); scope; scope = model.parentOf(scope)) {
    const value = declaredOn(model, scope, name);
    if (value !== undefined) return value;
  }
  const store = storeNamed(model, name);
  return store ? literal(store.value) : undefined;
}

/**
 * Lexical lookup of a dotted `path` from `elementId`: the element, then each container outward to the study root,
 * then the data store of that name, each read as the last run left it in the state, else as the file declares it
 * ({@link declaredOn}), so a label shows a threshold before any run. A lone `{reached}` is the element's own counter,
 * `_meta.reached.<element id>`, and 0 when it has none: a run that never reached it counts 0, and so does a file no
 * run has touched. It is never a container's count. `state.a.b` is absolute (`state._meta.reached.X` included).
 * `undefined` when nothing resolves.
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

/** Replaces every `{path}` that resolves with `String(value)`, and every `{path:%}` that resolves to a number with
 * it as a percentage; any other placeholder stays as written. */
export function resolvePlaceholdersIn(model: StudyModel, text: string, elementId: string): string {
  if (!text.includes('{')) return text;
  return text.replace(DRAWN_PLACEHOLDER, (match, path: string, percent: string | undefined) =>
    drawnValue(resolveStateIn(model, elementId, path), !!percent) ?? match);
}
