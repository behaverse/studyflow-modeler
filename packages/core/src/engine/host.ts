import type { PlanElement } from '@core/engine/plan';
import type { RunEvent } from '@core/engine/record';
import type { Entry } from '@core/engine/steps';
import type { StateTree } from '@core/model/state';

export type { StateTree };

export type Message = { id: string; flow: string; content: unknown; inReplyTo?: string };

/** For a pool that remembers: `turn` counts earlier exchanges from 0; under `memory: window`, `window` is how many it keeps. */
export type Conversation = { id: string; turn: number; window?: number };

/** A runner keys its draws by this, not by message ids, so a participant's draws repeat on a re-run; `n` counts from 0. */
export type Asker = { id: string; n: number; step?: string };

/** The messages a claimed element's runner exchanges while it runs. */
export type Talk = {
  send(line: { flow?: unknown; content?: unknown; id?: string; inReplyTo?: string }): void;
  /** The messages that arrived since the last take. */
  take(): Message[];
  /** Resolves when a message may have arrived: the time to take again. */
  arrived(): Promise<void>;
};

export type Handback = {
  /** Bound under the element's id: a step's result, a pool's answer, or what a gateway's conditions read. */
  result?: unknown;
  /** By the id a data edge targets. */
  values?: Record<string, unknown>;
  /** Properties it wrote, scope by scope. */
  state?: Record<string, Record<string, unknown>>;
  /** What it ran with (a package version, a model digest): kept for the record, never read as a value. */
  record?: Record<string, unknown>;
  durationMs?: number;
  /** Nothing goes back: the step that asked waits, as for a participant who never replies, until a boundary event ends the wait. */
  noReply?: boolean;
  /** Caught by an error boundary event naming this `errorCode`, or naming none (BPMN). */
  errorCode?: string;
};

/** A hand-off that failed after binding something: what it had bound is kept, and the step still fails. */
export class HandoffError extends Error {
  readonly partial: Handback | undefined;

  constructor(message: string, partial?: Handback) {
    super(message);
    this.name = 'HandoffError';
    this.partial = partial;
  }
}

export type Level = 'debug' | 'info' | 'warning' | 'error';

/** A line for the run's log, written at the depth of the step it is about. */
export type Note = (event: string, message: string, detail?: { level?: Level }) => void;

/** How a re-run reuses an earlier run's records; a host without one runs every step. */
export type Reuse = {
  /** `skipped` when its record stands, with the `values` it left in the state, by the id a data edge targets; a `live`
   * activity never skips. Notes are logged under the step's own line. */
  activity(id: string, live: boolean, note: Note): { skipped: boolean; run?: string; values?: Record<string, unknown>; superseded?: string };
  /** A gateway's recorded decision, when it may be replayed. */
  decision(id: string): { flow: string; run: string } | undefined;
  /** An activity ran: what it made is re-made, so what reads it runs again. */
  ran(id: string): void;
  /** A value the walk itself re-made (a list pass's collected outputs). */
  remade(id: string): void;
};

export type Host = {
  /** A live element never skips or replays. */
  claim(id: string): { name: string; live: boolean } | undefined;
  /** `signal` aborts when an interrupting boundary event, the scope's end or a failed pool stops the step. */
  perform(id: string, values: Record<string, unknown>, step: { attributes: Record<string, unknown>; message?: Message; conversation?: Conversation; asker?: Asker; talk?: Talk; note: Note; signal?: AbortSignal }): Promise<Handback>;
  /** Resolves `ms` from now, for the timer event `at`, unless `signal` aborts first. */
  wait(ms: number, signal: AbortSignal, at: string): Promise<void>;
  /** Milliseconds since the epoch; a host whose `wait` runs ahead of the machine (a virtual clock) says its time here. */
  clock(): number;
  /** Milliseconds that only move forward: a step's duration is the difference of two. */
  stopwatch(): number;
  /** From 0 up to 1, for a draw no seed decides. */
  random(): number;
  log: Note;
  /** A timestamp for a record, as the host writes them. */
  now(): string;
  reuse?: Reuse;
  /** Each event as it happens: the run's record, which the host keeps. */
  record?(event: RunEvent): void;
  /** An activity's data outputs, once it is done: the host notes what it made. */
  outputs?(id: string, targets: string[], entry: Entry, note: Note): void;
  /** The walk is about to leave an element. */
  passed?(id: string): void;
  /** A pool's token moves into `to`; the walk waits for it, so a host may show the move. */
  moved?(to: string, along: string | undefined, pool: string): void | Promise<void>;
  /** A gateway whose condition or stratum could not be read; a conditional event that does not hold asks with its
   * own id, and passes if named. */
  decide?(gateway: string, flows: string[], error: Error): string | undefined;
  /** Exploring: each decision by data or chance is the host's, at `<gateway>`, `<activity>:again` or `<activity>:ends`
   * (`message` for an event-based gateway's first message). */
  choose?(at: string, options: string[]): string;
};

export type WalkOptions = {
  /** Defaults to the study's; `null` runs unseeded whatever the study says. */
  seed?: string | number | null;
  /** The `state` tree the study carries from earlier runs. */
  state?: StateTree;
  maxSteps?: number;
  /** Walk each pool once, whatever its `participantMultiplicity`: a participant's session is one instance of its pool. */
  oneInstance?: boolean;
  /** Which instance of its pool that one is, 1-based (the browser's `?participant=`): a random gateway draws for it. */
  participant?: number;
  /** Draws and messages are the same at any concurrency; only arrival order, and so a block's places, is the run's to record. */
  concurrency?: number;
  /** By gateway id, checked against each `seedDigest` beforehand; such a gateway draws from its own seed, not the run's. */
  concealed?: Record<string, string>;
};

/** A deadlock: the run can go no further. Its name stays `Error`, as the run record writes it. */
export class Stuck extends Error {}

/** Another path ended the scope: it failed, left at a boundary event, or reached a terminate end event. */
export class Cancelled extends Error {
  constructor() {
    super('stopped: another path ended its scope');
    this.name = 'Cancelled';
  }
}

/** An interrupting boundary event that happened, with the message it caught. */
export type Due = { boundary: PlanElement; message?: Message };

/** The walk leaves the activity for its interrupting boundary event. */
export class Interrupted extends Error {
  readonly activity: string;
  readonly boundary: PlanElement;
  readonly caught: Message | undefined;

  constructor(activity: string, boundary: PlanElement, caught?: Message) {
    super(`${activity} ended by ${boundary.id}`);
    this.name = 'Interrupted';
    this.activity = activity;
    this.boundary = boundary;
    this.caught = caught;
  }
}

/** One path of a pool's walk: a token. A split gives a pool more, each walking on its own until a join takes them back. */
export type Thread = {
  /** The process it walks. */
  pool: string;
  /** Unique in the run; '' for a pool's own thread, before any split. */
  path: string;
  depth: number;
  /** The activities it is inside, outermost first; `stop` aborts the hand-offs inside once an interrupting event is due. */
  watching: { activity: string; flows: Map<string, PlanElement>; due: Due[]; stop: AbortController }[];
  /** The scopes it walks in, outermost first; one aborting stops every path still in it. */
  cancels: AbortSignal[];
  /** The message this pool last took from each other pool: what it sends back answers it. */
  heard: Map<string, string>;
  /** 1-based; `visits` counts how often this instance reached each random gateway. */
  participant: number;
  visits: Map<string, number>;
};

export function logAt(host: Host, thread: Thread, event: string, message: string, detail?: Parameters<Note>[2]): void {
  host.log(event, `${'  '.repeat(thread.depth + 1)}${message}`, detail);
}

/** Merged into the step's entry, never read as a value; the walk's own keys win. */
export function keepRecord(entry: Entry, handed: Handback): void {
  entry._runnerMs = handed.durationMs;
  const { record } = handed;
  if (!record || typeof record !== 'object' || Array.isArray(record)) return;
  for (const [key, value] of Object.entries(record)) if (!(key in entry)) entry[key] = value;
}
