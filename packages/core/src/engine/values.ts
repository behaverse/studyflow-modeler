import { evaluateFeel } from '@core/expression/feel';
import { PLACEHOLDER, filled } from '@core/placeholder';
import { DATA_TYPES, type Graph } from '@core/engine/graph';
import type { Note, StateTree } from '@core/engine/host';
import type { Expression, PlanElement } from '@core/engine/plan';
import type { Happening } from '@core/engine/record';

/** A pool instance's own values, over the study's. */
type Own = { pool: string; study: Values; state: StateTree; held: Map<string, unknown> };

/** `state.<scope>.<property>`, `state.<data store>` and the walk's own `state._meta`; every expression reads from here. */
export class Values {
  readonly state: StateTree;
  readonly trace: string[];
  /** The value each element produced this run, by id. */
  readonly held: Map<string, unknown>;
  private readonly graph: Graph;
  /** Every change to the state is an event of the record, so the state can be recovered from it. */
  private readonly record: (happened: Happening) => void;
  /** A pool instance's own values; none for the study's. */
  private readonly own?: Own;
  /** The reserved names warned about, each once a run however often its scope starts. */
  private readonly warned: Set<string>;

  constructor(graph: Graph, state: StateTree, record: (happened: Happening) => void = () => undefined, own?: Own) {
    this.graph = graph;
    this.record = record;
    this.own = own;
    this.warned = own?.study.warned ?? new Set();
    if (own) {
      this.state = overlay(own.study.state, own.state, (scope) => this.owns(scope));
      this.held = new InstanceHeld(own.study.held, own.held, (id) => this.holds(id));
      this.trace = own.study.trace;
    } else {
      this.state = state;
      this.held = new Map();
      this.trace = [];
    }
  }

  /** An instance owns its pool's properties, passes and values, so concurrent instances never read each other's arm;
   * counts and data stores are shared. */
  forInstance(pool: string): Values {
    return new Values(this.graph, {}, this.record, { pool, study: this, state: {}, held: new Map() });
  }

  private owns(scope: string): boolean {
    const { pool } = this.own!;
    if (scope === pool) return true;
    const element = this.graph.elements[scope];
    return !!element && !DATA_TYPES.has(element.type) && this.graph.poolOf(scope) === pool;
  }

  private holds(id: string): boolean {
    const declared = this.graph.propertyScope(id);
    if (declared) return this.owns(declared.scope);
    const element = this.graph.elements[id];
    return !!element && !DATA_TYPES.has(element.type) && this.graph.poolOf(id) === this.own!.pool;
  }

  /** `state._meta.reached.<id>`, kept in the study's state. */
  count(id: string): void {
    const reached = this.meta('reached');
    reached[id] = (reached[id] ?? 0) + 1;
    this.record({ event: 'reached', id });
  }

  /** The pass a pool's instance or a repeating activity is on: `state._meta.instance.<id>`, 1-based. */
  instance(id: string, pass: number): void {
    this.meta('instance')[id] = pass;
    if (this.own) this.own.study.meta('instance')[id] = pass;
    this.record({ event: 'instance', id, instance: pass });
  }

  /** No `value` clears the property. */
  set(scope: string, name: string, ...value: [unknown?]): void {
    put(this.state, scope, name, value);
    if (this.own && this.owns(scope)) put(this.own.study.state, scope, name, value);
    this.record(value.length > 0 ? { event: 'wrote', scope, name, value: value[0] } : { event: 'wrote', scope, name });
  }

  /** The study's, whichever instance writes it; no `value` clears it. */
  setStore(store: string, ...value: [unknown?]): void {
    if (value.length > 0) this.state[store] = value[0];
    else delete this.state[store];
    this.record(value.length > 0 ? { event: 'wrote', store, value: value[0] } : { event: 'wrote', store });
  }

  /** The data stores the state lacks take their initial value; what a run left in the others stays. */
  startStores(note: Note): void {
    for (const [name, store] of this.graph.stores) {
      if (name.startsWith('_')) {
        note('state.reserved', `    ${store}: names starting with _ are reserved`, { level: 'warning' });
        continue;
      }
      const value = this.graph.storeValue(store);
      if (value !== undefined && !(store in this.state)) this.setStore(store, structuredClone(value));
    }
  }

  meta(quantity: string): Record<string, any> {
    return ((this.state._meta ??= {})[quantity] ??= {});
  }

  /** A data store, or a reference to one, is written in the state alone; a declared property in both. */
  store(id: string, value: unknown): void {
    const store = this.graph.storeOf(id);
    if (store) {
      this.setStore(store, value);
      return;
    }
    this.held.set(id, value);
    const declared = this.graph.propertyScope(id);
    if (declared) this.set(declared.scope, declared.name, value);
  }

  /** For a runner in the walk's own process, which hands back no state file: the innermost declaring scope, else the
   * data store of that name. */
  write(name: string, value: unknown, from: string): string | undefined {
    const scope = this.graph.scopeChain(from).find((candidate) => this.graph.properties.get(candidate)?.has(name));
    const store = this.graph.stores.get(name);
    if (!scope && store) {
      this.setStore(store, value);
      return store;
    }
    if (!scope) return undefined;
    if (this.graph.readonly.get(scope)?.has(name)) {
      throw new Error(`'${name}' is set by the Parameters wired into ${scope}, so nothing inside it writes it.`);
    }
    const declared = this.graph.properties.get(scope)!.get(name)!;
    this.set(scope, name, value);
    if (declared.id) this.held.set(declared.id, value);
    return scope;
  }

  /** The properties in scope of an element, and the data stores, by name: what `{name}` and a condition read there. */
  inScope(id: string): Record<string, unknown> {
    const declared = Object.fromEntries([...this.graph.stores.keys(), ...this.graph.scopeChain(id).reverse()
      .flatMap((scope) => [...(this.graph.properties.get(scope)?.keys() ?? [])])].map((name) => [name, undefined]));
    return { ...declared, ...this.scopeValues(id) };
  }

  /** The names an expression reads: `state`, then every element's value by its id and by its name, a data store's by its id. */
  private namespace(): Record<string, unknown> {
    const space: Record<string, unknown> = { state: { ...this.state, trace: [...this.trace] } };
    for (const store of this.graph.stores.values()) if (store in this.state) space[store] = this.state[store];
    for (const [id, value] of this.held) {
      space[id] = value;
      const name = this.graph.plan.names[id];
      if (name) space[name] = value;
    }
    return space;
  }

  /** The data stores, then the properties in scope of an element, the innermost winning. */
  private scopeValues(id: string): Record<string, unknown> {
    const space: Record<string, unknown> = {};
    for (const [name, store] of this.graph.stores) if (store in this.state) space[name] = this.state[store];
    for (const scope of this.graph.scopeChain(id).reverse()) {
      const held = this.state[scope] ?? {};
      for (const name of this.graph.properties.get(scope)?.keys() ?? []) if (name in held) space[name] = held[name];
    }
    return space;
  }

  /** BPMN's per-expression `language` must be unset or FEEL. */
  evaluate(expression: Expression, scope?: string, extra: Record<string, unknown> = {}): unknown {
    if (expression.language && !expression.language.toLowerCase().includes('feel')) {
      throw new Error(`a ${expression.language} expression — every Studyflow expression is FEEL`);
    }
    // Every property declared in scope is bound, one not written yet as null, so a condition may test it before a pass sets it.
    const { value, error } = evaluateFeel(expression.body, { ...this.namespace(), ...(scope ? this.inScope(scope) : {}), ...extra });
    if (error) throw new Error(error);
    return value;
  }

  /** Each property from its `value`, one with none cleared, so no pass reads what the one before wrote. */
  startScope(id: string, note: Note): void {
    const loop = this.graph.get(id)?.loop;
    for (const [name, declared] of this.graph.properties.get(id) ?? []) {
      const reserved = name.startsWith('_');
      if (reserved && !this.warned.has(`${id}.${name}`)) {
        this.warned.add(`${id}.${name}`);
        note('state.reserved', `    ${id}.${name}: names starting with _ are reserved`, { level: 'warning' });
      }
      if (declared.value === undefined) {
        // A list pass's item and output are the loop's, which sets them before the pass.
        const bound = loop?.kind === 'multiInstance' && (name === loop.inputItem || name === loop.outputItem);
        if (bound || !(name in (this.state[id] ?? {}))) continue;
        this.set(id, name);
        if (declared.id) this.held.delete(declared.id);
      } else if (!reserved) {
        this.set(id, name, structuredClone(declared.value));
        // The value space reads the same, so a hand-off cannot echo the pass before back into a reset scope.
        if (declared.id) this.held.set(declared.id, this.state[id][name]);
      }
    }
  }

  /** In the order docs/reference.qmd gives ("Placeholders"); a lone `{reached}` falls back to the element's own counter. */
  cite(path: string, scope: string): unknown {
    const [head, ...fields] = path.split('.');
    if (head === 'state') return dig(this.state, fields);
    for (const id of this.graph.scopeChain(scope)) {
      const found = dig(this.state[id], [head, ...fields]);
      if (found !== undefined && found !== null) return found;
    }
    const store = this.graph.stores.get(head) ?? this.graph.storeOf(head);
    if (store) {
      const found = dig(this.state[store], fields);
      if (found !== undefined && found !== null) return found;
    }
    const named = Object.entries(this.graph.plan.names).find(([, name]) => name === head)?.[0];
    const id = this.held.has(head) ? head : named;
    const found = id === undefined ? undefined : dig(this.held.get(id), fields);
    if ((found === undefined || found === null) && head === 'reached' && fields.length === 0) return this.meta('reached')[scope] ?? 0;
    return found ?? undefined;
  }

  /** An attribute that is one placeholder alone takes the value as held (a number stays a number); one that resolves
   * to nothing stays as written. */
  resolved(element: PlanElement): Record<string, unknown> {
    const cited = (path: string): unknown => this.cite(path, element.id);
    const typed = Object.entries(element.extensions.find((extension) => extension.typed)?.attributes ?? {})
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string');
    return Object.fromEntries(Object.entries({ ...Object.fromEntries(typed), ...element.attributes }).map(([name, text]) => {
      const whole = new RegExp(`^${PLACEHOLDER.source}$`, 'u').exec(text.trim());
      return [name, whole ? cited(whole[1]) ?? text : filled(text, cited)];
    }));
  }

  /** The state tree goes under `state`, a key no element may take; a data store's value under its id and each reference's. */
  json(): Record<string, unknown> {
    const shadow: Record<string, unknown> = {};
    for (const [id, value] of this.held) {
      try {
        const json = JSON.stringify(value);
        if (json !== undefined) shadow[id] = JSON.parse(json);
      } catch { /* not JSON-able: it stays with the walk */ }
    }
    shadow.state = JSON.parse(JSON.stringify(this.state));
    const state = shadow.state as StateTree;
    for (const store of this.graph.stores.values()) {
      if (store in state) for (const id of [store, ...this.graph.referencesOf(store)]) shadow[id] = state[store];
    }
    return shadow;
  }

  /** By source id; one without a value this run gives its `uri`, else null. */
  inputsOf(element: PlanElement): Record<string, unknown> | null {
    const sources = element.inputs.map((input) => input.source);
    return sources.length === 0 ? null : Object.fromEntries(sources.map((source) => [source, this.inputValue(source)]));
  }

  /** A declared property not held this run, such as a list pass's item, is read from its scope. */
  private inputValue(source: string): unknown {
    const store = this.graph.storeOf(source);
    if (store) return store in this.state ? this.state[store] : this.graph.uriOf(store) ?? this.graph.uriOf(source) ?? null;
    const declared = this.graph.propertyScope(source);
    if (declared && !this.held.has(source)) return this.state[declared.scope]?.[declared.name] ?? null;
    return this.held.has(source) ? this.held.get(source) : this.graph.uriOf(source) ?? null;
  }

  /** Data objects are the runner's to fill: given `bound`, only properties and stores it left take the result. */
  bind(element: PlanElement, value: unknown, bound?: ReadonlySet<string>): void {
    this.store(element.id, value);
    for (const { target, transformation, language } of element.outputs) {
      if (!target) continue;
      if (bound && (bound.has(target) || (!this.graph.propertyScope(target) && !this.graph.storeOf(target)))) continue;
      const narrowed = value !== null && value !== undefined && transformation
        ? this.evaluate({ body: transformation, language }, element.id, { result: value })
        : value;
      this.store(target, narrowed);
    }
  }
}

/** What one pool instance sees, read as a plain tree by expressions, spreads and JSON. */
function overlay(study: StateTree, own: StateTree, owns: (scope: string) => boolean): StateTree {
  const passes = (): Record<string, any> => ((own._meta ??= {}).instance ??= {});
  const meta: Record<string, any> = new Proxy({}, {
    get: (_target, key) => (key === 'instance' ? passes() : typeof key === 'string' ? study._meta?.[key] : undefined),
    set: (_target, key, value) => {
      if (key === 'instance') (own._meta ??= {}).instance = value;
      else if (typeof key === 'string') (study._meta ??= {})[key] = value;
      return true;
    },
    has: (_target, key) => key === 'instance' || (typeof key === 'string' && key in (study._meta ?? {})),
    ownKeys: () => [...new Set([...Object.keys(study._meta ?? {}), 'instance'])],
    getOwnPropertyDescriptor: (_target, key): PropertyDescriptor | undefined =>
      (typeof key === 'string' && key in meta ? { value: meta[key], writable: true, enumerable: true, configurable: true } : undefined),
  });
  const at = (key: string): StateTree => (owns(key) ? own : study);
  const tree: StateTree = new Proxy({}, {
    get: (_target, key) => (key === '_meta' ? meta : typeof key === 'string' ? at(key)[key] : undefined),
    set: (_target, key, value) => {
      // `_meta` is the walk's own: changed through its quantities, never replaced.
      if (typeof key === 'string' && key !== '_meta') at(key)[key] = value;
      return true;
    },
    deleteProperty: (_target, key) => (typeof key === 'string' && key !== '_meta' ? delete at(key)[key] : true),
    has: (_target, key) => key === '_meta' || (typeof key === 'string' && key in at(key)),
    ownKeys: () => [...new Set(['_meta', ...Object.keys(study).filter((key) => key !== '_meta' && !owns(key)), ...Object.keys(own).filter((key) => key !== '_meta')])],
    getOwnPropertyDescriptor: (_target, key): PropertyDescriptor | undefined =>
      (typeof key === 'string' && key in tree ? { value: tree[key], writable: true, enumerable: true, configurable: true } : undefined),
  });
  return tree;
}

/** One pool instance's `held`, over the study's. */
class InstanceHeld extends Map<string, unknown> {
  private readonly study: Map<string, unknown>;
  private readonly own: Map<string, unknown>;
  private readonly holds: (id: string) => boolean;

  constructor(study: Map<string, unknown>, own: Map<string, unknown>, holds: (id: string) => boolean) {
    super();
    this.study = study;
    this.own = own;
    this.holds = holds;
  }

  override get(id: string): unknown {
    return this.holds(id) ? this.own.get(id) : this.study.get(id);
  }

  override has(id: string): boolean {
    return this.holds(id) ? this.own.has(id) : this.study.has(id);
  }

  /** An instance's own value reaches the study's too: what the run ends holding is the last written. */
  override set(id: string, value: unknown): this {
    if (this.holds(id)) this.own.set(id, value);
    this.study.set(id, value);
    return this;
  }

  override delete(id: string): boolean {
    return this.holds(id) ? this.own.delete(id) : this.study.delete(id);
  }

  override get size(): number {
    return [...this.entries()].length;
  }

  override *entries(): MapIterator<[string, unknown]> {
    yield* this.own.entries();
    for (const entry of this.study) if (!this.holds(entry[0])) yield entry;
  }

  override [Symbol.iterator](): MapIterator<[string, unknown]> {
    return this.entries();
  }
}

function put(state: StateTree, scope: string, name: string, value: [unknown?]): void {
  const held = (state[scope] ??= {});
  if (value.length > 0) held[name] = value[0];
  else delete held[name];
}

export function dig(value: unknown, fields: string[]): unknown {
  let at = value;
  for (const field of fields) {
    if (at === null || typeof at !== 'object') return undefined;
    at = (at as Record<string, unknown>)[field];
  }
  return at;
}
