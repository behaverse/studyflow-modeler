import type { Message, StateTree } from '@core/engine/host';
import type { Entry } from '@core/engine/steps';

/** A run's one record: its state, the stamps on its elements and a repository's commits are all read off these events. */
export type RunEvent = {
  at: string;
  /** `<pool>#<instance>`, for a pool of several instances, whose events interleave. */
  participant?: string;
} & (
  /** `stamp` is the run's own record on the study's root. The host's, not the walk's. */
  | { event: 'started'; run: string; state: StateTree; stamp: Record<string, unknown> }
  /** A token reached a node or took a sequence flow: one more in `_meta.reached.<id>`. */
  | { event: 'reached'; id: string }
  /** A pool's instance, or a repeating activity's pass, began: `_meta.instance.<id>`. */
  | { event: 'instance'; id: string; instance: number }
  /** No `value` clears the property. */
  | { event: 'wrote'; scope: string; name: string; value?: unknown }
  /** No `value` clears `state.<store>`. */
  | { event: 'wrote'; store: string; value?: unknown }
  /** A step ran, an event was passed, or a gateway took `flow`. */
  | { event: 'executed'; id: string; flow?: string; entry?: Entry }
  | { event: 'failed'; id: string; entry: Entry }
  /** A step was skipped, or a gateway's decision replayed, on the record of run `run` (made at `trusted`). */
  | { event: 'reused'; id: string; run: string; flow?: string; trusted?: string }
  | { event: 'sent'; message: Message }
  /** A pool a runner plays answered a message, or could not (`entry.status`). */
  | { event: 'answered'; id: string; entry: Entry }
  /** An artifact a step made, or one staged in for it. The host's. */
  | { event: 'created' | 'imported'; id: string; uri: string }
  /** The host's. */
  | { event: 'finished'; status: 'ok' | 'error' }
);

/** A run's events without the time the host adds to each. */
export type Happening = RunEvent extends infer Event ? (Event extends RunEvent ? Omit<Event, 'at'> : never) : never;

/** The state the walk holds at its end, so a run's record is enough to recover it. */
export function stateOf(events: readonly RunEvent[], start: StateTree = {}): StateTree {
  let state: StateTree = structuredClone(start);
  const meta = (quantity: string): Record<string, any> => ((state._meta ??= {})[quantity] ??= {});
  for (const happened of events) {
    switch (happened.event) {
      case 'started':
        state = structuredClone(happened.state);
        break;
      case 'reached': {
        const reached = meta('reached');
        reached[happened.id] = (reached[happened.id] ?? 0) + 1;
        break;
      }
      case 'instance':
        meta('instance')[happened.id] = happened.instance;
        break;
      case 'wrote': {
        if ('store' in happened) {
          if ('value' in happened) state[happened.store] = structuredClone(happened.value);
          else delete state[happened.store];
          break;
        }
        const scope = (state[happened.scope] ??= {});
        if ('value' in happened) scope[happened.name] = structuredClone(happened.value);
        else delete scope[happened.name];
        break;
      }
      default:
    }
  }
  return state;
}

/** What a step wrote into the state, between the token reaching it and its record of `when`, or a skip on that record.
 * Undefined when the events hold neither. */
export function writtenBy(events: readonly RunEvent[], id: string, when: string): StateTree | undefined {
  const end = events.findIndex((happened) => (happened.event === 'executed' && happened.id === id && happened.at === when)
    || (happened.event === 'reused' && happened.id === id && happened.trusted === when));
  if (end < 0) return undefined;
  const reached = events.findLastIndex((happened, at) => at < end && happened.event === 'reached' && happened.id === id);
  return stateOf(events.slice(reached + 1, end));
}

/** The time each element last did what its study records of it, by id. */
export type Stamping = {
  /** Steps that ran, and events passed. */
  executed: Map<string, string>;
  /** The flow each gateway took, and when. */
  decided: Map<string, { flow: string; when: string }>;
  /** Steps skipped, and decisions replayed: when, and the `when` of the record trusted. */
  reused: Map<string, { when: string; trusted: string }>;
  created: Map<string, string>;
  imported: Map<string, string>;
};

export function recordOf(events: readonly RunEvent[]): Stamping {
  const record: Stamping = { executed: new Map(), decided: new Map(), reused: new Map(), created: new Map(), imported: new Map() };
  for (const happened of events) {
    switch (happened.event) {
      case 'executed':
        if (happened.flow) record.decided.set(happened.id, { flow: happened.flow, when: happened.at });
        else record.executed.set(happened.id, happened.at);
        break;
      case 'reused':
        record.reused.set(happened.id, { when: happened.at, trusted: happened.trusted ?? '' });
        break;
      case 'created':
      case 'imported':
        record[happened.event].set(happened.id, happened.at);
        break;
      default:
    }
  }
  return record;
}
