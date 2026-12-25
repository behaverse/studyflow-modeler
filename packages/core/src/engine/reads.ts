import type { Graph } from '@core/engine/graph';
import { PLACEHOLDER } from '@core/placeholder';

/* What an element reads and makes, as the plan says it: how a re-run knows whose record still stands. */

/** A value of the run, under one key whichever way it is named. */
export type Thing = {
  key: string;
  /** Its path in the state; none for a value only the walk's memory, or a file, holds. */
  place?: string[];
  /** The element it was named by: a reference to a data store may have a `uri` of its own. */
  id?: string;
};

/** `through` an `expression` (a condition, a placeholder in an attribute) the walk reads what the run holds. A runner reads
 * the rest: the data of an `edge` from its file, what its `arguments` name so too unless it is live. */
export type Read = Thing & { through: 'expression' | 'arguments' | 'edge' };

const placed = (place: string[], id?: string): Thing => ({ key: JSON.stringify(place), place, id });

export function thingOf(graph: Graph, id: string): Thing {
  const store = graph.storeOf(id);
  const declared = graph.propertyScope(id);
  if (store) return placed([store], id);
  if (declared) return placed([declared.scope, declared.name], id);
  const uri = graph.uriOf(id);
  return { key: uri ? `file ${uri}` : id, id };
}

/** `state` and the path after it, wherever a text cites one. */
const STATE = /(?<![\p{L}\p{N}_]\.?)state(?![\p{L}\p{N}_])((?:\.[\p{L}\p{N}_-]+)*)/gu;

/** Whether a text names something itself: `n` in `n >= 5` or `n.total`, not in `state._meta.reached.n`. */
function names(text: string, name: string | undefined): boolean {
  if (!name || !text.includes(name)) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}_]\\.?)${name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'u').test(text);
}

/** Everything a name in `text`, read at `scope`, may stand for (`Values`). One too many costs a step run again; one too few
 * would keep a record that no longer stands. */
function citedIn(graph: Graph, text: string, scope: string): Thing[] {
  if (!text.trim()) return [];
  const around = graph.scopeChain(scope);
  const paths = [...text.matchAll(STATE)].map(([, path]) => path.split('.').slice(1));
  /** Whether a path leads to a value, into it or around it. */
  const along = (place: string[]): boolean => paths.some((path) => path.every((part, i) => i >= place.length || part === place[i]));
  return [
    ...[...graph.properties].flatMap(([at, declared]) => [...declared]
      .filter(([name]) => along([at, name]) || (around.includes(at) && names(text, name)))
      .map(([name, { id }]) => placed([at, name], id))),
    ...[...graph.stores].filter(([name, store]) => along([store]) || names(text, name)).map(([, store]) => thingOf(graph, store)),
    ...Object.keys(graph.elements).filter((id) => names(text, id) || names(text, graph.plan.names[id])).map((id) => thingOf(graph, id)),
    ...paths.map((path) => placed(path)),
    ...(names(text, 'reached') ? [placed(['_meta', 'reached', scope])] : []),
  ];
}

const placeholdersIn = (texts: readonly unknown[]): string => texts.flat()
  .flatMap((text) => (typeof text === 'string' ? [...text.matchAll(PLACEHOLDER)].map(([, path]) => path) : [])).join('\n');

/** A flow's condition, and a boundary event's, is read where the element it leaves stands. An element's own properties
 * start again with each visit, so what they held before is nothing it reads. */
export function readsOf(graph: Graph, id: string): Read[] {
  const element = graph.elements[id];
  const { attributes: { additionalArguments: _runners, ...attributes }, extensions, inputs, outputs, loop, timer } = element;
  const scope = graph.leaves(id) ?? id;
  const typed = extensions.find((extension) => extension.typed)?.attributes ?? {};
  const loops = loop?.kind === 'multiInstance' ? [loop.cardinality, loop.completion] : [loop?.condition];
  const expressions = [
    placeholdersIn([...Object.values(attributes), ...Object.values(typed), timer?.duration, timer?.date, timer?.cycle]),
    // A gateway's factors are names, as a placeholder's text is.
    extensions[0]?.attributes.stratifyBy,
    ...[element.condition, element.completion, ...loops].map((expression) => expression?.body),
    ...outputs.map(({ transformation }) => transformation),
  ].filter(Boolean).join('\n');

  // Read in more ways than one, a thing counts as read in the first, which asks the most of the run.
  const reads = new Map<string, Read>();
  const add = (through: Read['through'], things: Thing[]): void => things.forEach((thing) => { if (!reads.has(thing.key)) reads.set(thing.key, { ...thing, through }); });
  if (loop?.kind === 'multiInstance' && loop.input) add('expression', [thingOf(graph, loop.input)]);
  add('expression', citedIn(graph, expressions, scope));
  add('arguments', citedIn(graph, placeholdersIn([element.additionalArguments]), scope));
  for (const { source, transformation } of inputs) {
    add('edge', [thingOf(graph, source)]);
    add('arguments', citedIn(graph, transformation ?? '', scope));
  }
  return [...reads.values()].filter(({ place }) => place?.[0] !== id);
}

/** Its own result, and the `targets` its data edges write, as drawn or as its record says. A sub-process or a call makes only
 * the list its passes add to: the steps inside make what its edges show. */
export function makesOf(graph: Graph, id: string, targets = graph.elements[id]?.outputs.map(({ target }) => target) ?? []): Thing[] {
  const loop = graph.elements[id]?.loop;
  return [...(graph.bodyOf(id) ? [] : [id, ...targets]), loop?.kind === 'multiInstance' ? loop.output : null]
    .filter((made): made is string => !!made).map((made) => thingOf(graph, made));
}
