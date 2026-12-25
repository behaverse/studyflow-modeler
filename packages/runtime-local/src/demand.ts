import { GATEWAY_TYPES, type Graph } from '@core/engine/graph';
import type { Ledger } from '@core/engine/ledger';
import { makesOf, type Read, type Thing } from '@core/engine/reads';

/* A value in memory alone comes back only from its step, run in its place, so which steps run again for one is settled before
 * the walk starts. One too many costs its time; one too few leaves another without its value.
 *
 * A place is where the walk reads: an element, or a way out of one (a flow, a boundary event), whose condition it reads
 * whether or not it goes that way. */

export type Foresight = {
  graph: Graph;
  live: ReadonlySet<string>;
  ledger: Ledger;
  /** Whether the record of a step or a gateway stands, as far as its drawing and its files say. */
  stands(id: string): boolean;
  /** Whether an element is drawn as the last run drew it. */
  asDrawn(id: string): boolean;
};

/** The element whose record answers for a place: a step's for itself, a decision's for the flows it weighs too. What the
 * walk goes through each time has none. */
function keeperOf(graph: Graph, id: string): string | undefined {
  const flow = graph.elements[id].type === 'sequenceFlow';
  const from = flow ? graph.leaves(id)! : id;
  const { type } = graph.elements[from];
  if (type.endsWith('Event') || type === 'parallelGateway' || type === 'inclusiveGateway') return undefined;
  return !flow || GATEWAY_TYPES.has(type) ? from : undefined;
}

const once = <Value>(compute: (id: string) => Value): ((id: string) => Value) => {
  const known = new Map<string, Value>();
  return (id) => {
    if (!known.has(id)) known.set(id, compute(id));
    return known.get(id)!;
  };
};

/** The steps whose records stand and which run again all the same, as something this run runs or evaluates needs a value only
 * they give back. */
export function stepsToRepeat(foresight: Foresight): Set<string> {
  const { graph, live, ledger } = foresight;
  const { anew, places, makersOf } = outlook(foresight);
  const repeated = new Set<string>();
  /** Whether a skip of `maker` leaves what is read at `id`: in a file a runner loads, or written into the state again. */
  const givenBack = (read: Read, maker: string, id: string): boolean => {
    const loaded = read.through === 'edge' || (read.through === 'arguments' && !live.has(id));
    return (loaded && !!read.id && !!graph.uriOf(read.id)) || !!ledger.last(maker)?.wrote.has(read.key);
  };
  const pull = (id: string): void => {
    for (const read of ledger.reads(id)) {
      for (const maker of makersOf(read, id)) {
        if (repeated.has(maker) || givenBack(read, maker, id)) continue;
        repeated.add(maker);
        pull(maker);
      }
    }
  };
  for (const id of places) {
    const keeper = keeperOf(graph, id);
    if (!keeper || anew.has(keeper)) pull(id);
  }
  for (const pool of graph.participants.keys()) if (live.has(pool)) pull(pool);
  return repeated;
}

/** In rounds: what may come out otherwise than last time leads the walk elsewhere, or makes what another reads. */
function outlook({ graph, live, ledger, ...foresight }: Foresight): { anew: ReadonlySet<string>; places: ReadonlySet<string>; makersOf(thing: Thing, id: string): string[] } {
  const stands = once((id) => foresight.stands(id));
  const makers = new Map<string, string[]>();
  for (const id of graph.walked) for (const { key } of makesOf(graph, id)) makers.set(key, [...(makers.get(key) ?? []), id]);
  const anew = new Set<string>();
  for (;;) {
    const { places, before } = ahead(graph, ledger, anew);
    const makersOf = ({ key }: Thing, id: string): string[] => (makers.get(key) ?? []).filter((maker) => before(maker, id) !== 'never');
    const otherwise = (id: string): boolean => {
      const from = graph.leaves(id);
      const last = ledger.last(from ?? id);
      if (!last || live.has(id) || !foresight.asDrawn(id)) return true;
      // Left by no way still drawn: the last run stopped there, or the way it took is gone.
      if (from && !graph.waysOut(from).some((way) => last.taken.has(way.id))) return true;
      if (keeperOf(graph, id) === id && (!last.execution || !stands(id))) return true;
      // A record rests on the files its step left, too, which another step may write again.
      const files = makesOf(graph, id).filter((thing) => thing.id && graph.uriOf(thing.id));
      return [...ledger.reads(id), ...files].some((thing) => {
        const made = makersOf(thing, id);
        const latest = made.filter((maker) => !made.some((other) => before(maker, other) === 'surely'));
        return made.some((maker) => anew.has(maker) || before(maker, id) === 'maybe')
          || startsOf(graph, thing).some((start) => !foresight.asDrawn(start))
          || latest.length > 1 || last.found.get(id)?.[thing.key]?.by !== (latest[0] && ledger.last(latest[0])?.execution);
      });
    };
    const more = [...places].filter((id) => !anew.has(id) && otherwise(id));
    if (more.length === 0) return { anew, places, makersOf };
    // What holds a place may end at another of its boundary events.
    for (const id of more) for (const other of [id, keeperOf(graph, id) ?? id, ...graph.enclosing(id)]) anew.add(other);
  }
}

/** What gives a value of the state its start: the data store or property that declares it, or what is wired into the
 * sub-process it is a parameter of. */
function startsOf(graph: Graph, { place, id }: Thing): string[] {
  if (!place) return [];
  return id ? [graph.storeOf(id) ?? id] : graph.elements[place[0]]?.inputs.map(({ source }) => source) ?? [];
}

/** Where the walk may go, given what may come out otherwise than last time. */
function ahead(graph: Graph, ledger: Ledger, anew: ReadonlySet<string>) {
  const ids = (elements: { id: string }[] | undefined): string[] => (elements ?? []).map(({ id }) => id);
  const inside = (id: string): string[] => { const body = graph.bodyOf(id); return body ? ids(graph.entriesOf(body)) : []; };
  const taken = (way: string): boolean => !!ledger.last(graph.leaves(way)!)?.taken.has(way);
  /** Whether an element may be left by another way than last time. */
  const turned = once((id) => [id, ...ids(graph.waysOut(id))].some((place) => anew.has(place)));

  /** By its flows, and past its last out of what holds it. */
  const onward = (id: string): string[] => {
    const flows = graph.outgoing.get(id);
    if (flows?.length) return ids(flows);
    const parent = graph.elements[id].parent ?? '';
    return (graph.elements[parent] ? [parent] : ids(graph.callers.get(parent))).flatMap(onward);
  };
  const next = once((id): string[] => {
    const from = graph.leaves(id);
    if (from && !turned(from) && !taken(id)) return [];
    if (graph.elements[id].type === 'sequenceFlow') return [graph.elements[id].attributes.targetRef];
    const within = inside(id);
    return [...ids(graph.boundaries.get(id)), ...(within.length > 0 ? within : onward(id))];
  });
  const from = (starts: string[]): Set<string> => {
    const seen = new Set<string>();
    const queue = [...starts];
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (seen.has(id) || !graph.elements[id]) continue;
      seen.add(id);
      queue.push(...next(id));
    }
    return seen;
  };
  const after = once((id) => from(next(id)));
  const leads = (starts: string[], id: string): boolean => starts.some((start) => start === id || after(start).has(id));
  const places = from(graph.plan.processes.flatMap((process) => ids(graph.entriesOf(process))));

  /** What an element may be left by, in groups of which the walk may take one and not another. */
  const choices = [...places].map((id) => {
    const { type, attributes } = graph.elements[id];
    const flows = GATEWAY_TYPES.has(type) ? [] : (graph.outgoing.get(id) ?? []).filter((flow) => !flow.condition && flow.id !== attributes.default);
    const sure = [...inside(id), ...ids(flows)];
    return [sure, ...ids(graph.waysOut(id)).filter((way) => !sure.includes(way)).map((way) => [way])];
  }).filter((groups) => groups.length > 1);

  return {
    places,
    /** Whether a step has run by the time the walk reads at `id`. Maybe, when a choice may lead past it, or nothing orders the
     * two: they are in two pools, on two paths side by side, or on either side of a choice. */
    before(maker: string, id: string): 'never' | 'maybe' | 'surely' {
      if (maker === id || !places.has(maker)) return 'never';
      if (!after(maker).has(id)) return after(id).has(maker) ? 'never' : 'maybe';
      return choices.some((groups) => groups.some((group) => leads(group, maker)) && groups.some((group) => leads(group, id) && !leads(group, maker))) ? 'maybe' : 'surely';
    },
  };
}
