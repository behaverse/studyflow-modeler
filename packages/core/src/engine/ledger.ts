import type { Graph } from '@core/engine/graph';
import type { StateTree } from '@core/engine/host';
import { makesOf, readsOf, type Read } from '@core/engine/reads';
import { applied, type RunEvent } from '@core/engine/record';
import { dig } from '@core/engine/values';

/** Each thing read, by key: the execution that made it, and what the state held, as JSON. A live element is named without
 * the time where the state or a file holds what it made: that is new each run, and compared by its value. */
type Found = Record<string, { by?: string; value?: string }>;

/** One coming of a token to an element. */
type Visit = {
  /** What the element read as it began, and what each way out of it read as it ended, by who read it. */
  found: Map<string, Found>;
  /** What was written into the state meanwhile, by key. */
  wrote: Map<string, unknown>;
  /** The flows and boundary events the walk left it by. */
  taken: Set<string>;
  /** What its data edges wrote, by the id each targets: it may be drawn otherwise since. */
  generated?: string[];
  /** What its record stands for, once it left one or was reused on one: what is written from then on is another's. */
  execution?: string;
};

/** The runs' record, read for what a re-run may reuse: a record stands only while its element finds what it found then. */
export class Ledger {
  private readonly graph: Graph;
  private readonly live: ReadonlySet<string>;
  private state: StateTree = {};
  /** The execution each thing of this run comes from, by key. */
  private readonly made = new Map<string, string>();
  /** The execution a step repeated, by its own: one run again on a record that stood made the same. */
  private readonly repeated = new Map<string, string>();
  /** The last one of each element in the run heard last. */
  private readonly visits = new Map<string, Visit>();
  /** By the record each left, or was last reused on. */
  private readonly settled = new Map<string, Visit>();
  private readonly known = new Map<string, Read[]>();

  constructor(graph: Graph, live: ReadonlySet<string>) {
    this.graph = graph;
    this.live = live;
  }

  hear(event: RunEvent): void {
    this.state = applied(this.state, event);
    switch (event.event) {
      case 'started':
        this.made.clear();
        this.visits.clear();
        break;
      case 'reached':
        this.reached(event.id);
        break;
      case 'wrote': {
        const key = JSON.stringify('store' in event ? [event.store] : [event.scope, event.name]);
        for (const [id, { execution, wrote }] of this.visits) {
          if (execution) continue;
          wrote.set(key, event.value);
          // A live runner may write the state along no data edge; what another wrote meanwhile is named once that ends.
          if (this.live.has(id)) this.made.set(key, id);
        }
        break;
      }
      case 'executed':
        if (event.trusted) this.repeated.set(`${event.id} ${event.at}`, this.execution(event.id, event.trusted));
        this.ended(event.id, event.at, event.entry?.generated as string[] | undefined);
        break;
      case 'reused':
        this.ended(event.id, event.trusted ?? '', this.settled.get(`${event.id} ${event.trusted}`)?.generated);
        break;
      default:
    }
  }

  /** The visit that left an element's record of `when`, or was last reused on it. */
  visit(id: string, when: string | undefined): Visit | undefined {
    return this.settled.get(`${id} ${when}`);
  }

  /** The last visit of an element in the run heard last. */
  last(id: string): Visit | undefined {
    return this.visits.get(id);
  }

  reads(id: string): Read[] {
    const reads = this.known.get(id) ?? (this.graph.elements[id] ? readsOf(this.graph, id) : []);
    this.known.set(id, reads);
    return reads;
  }

  /** What `reader` finds now. */
  finds(reader: string): Found {
    return Object.fromEntries(this.reads(reader).map(({ key, place }) => [key, {
      by: this.made.get(key), ...(place ? { value: JSON.stringify(dig(this.state, place)) } : {}),
    }]));
  }

  private reached(id: string): void {
    const from = this.graph.leaves(id);
    if (from) this.visits.get(from)?.taken.add(id);
    if (this.graph.elements[id]?.type !== 'sequenceFlow') this.visits.set(id, { found: new Map([[id, this.finds(id)]]), wrote: new Map(), taken: new Set() });
  }

  /** The execution the record an element left at `when` stands for. */
  private execution(id: string, when: string): string {
    return this.repeated.get(`${id} ${when}`) ?? `${id} ${when}`;
  }

  private ended(id: string, when: string, generated: string[] | undefined): void {
    const visit = this.visits.get(id);
    if (!visit) return;
    const live = this.live.has(id);
    visit.execution = this.execution(id, when);
    visit.generated = generated;
    for (const { key, place, id: named } of makesOf(this.graph, id, generated ?? [])) {
      this.made.set(key, live && (place || this.graph.uriOf(named!)) ? id : visit.execution);
    }
    // What a step deleted since wrote it to may be drawn no more.
    if (!this.graph.elements[id]) for (const key of visit.wrote.keys()) this.made.set(key, visit.execution);
    for (const way of this.graph.waysOut(id)) visit.found.set(way.id, this.finds(way.id));
    this.settled.set(`${id} ${when}`, visit);
  }
}
