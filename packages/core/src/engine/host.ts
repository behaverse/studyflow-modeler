import type { PlanElement } from '@core/engine/plan';
import type { RunEvent } from '@core/engine/record';
import type { Entry } from '@core/engine/steps';
import type { StateTree } from '@core/model/state';

/* The interface a host of the walk provides, and the types the walk's parts share: a pool's thread, the interrupt
   that leaves an activity for its boundary event, the log at a step's depth. */

export type { StateTree };

/** A message along a message flow. */
export type Message = { id: string; flow: string; content: unknown; inReplyTo?: string };

/** Which conversation a message to a pool that remembers belongs to: the pool and the instance of the pool asking it,
 * and how many exchanges of it came before (`turn`, from 0). Under `memory: window`, `window` is how many of the latest
 * exchanges the pool remembers beside the instructions. */
export type Conversation = { id: string; turn: number; window?: number };

/** Who asks a pool a runner plays, whatever the pool remembers: the instance of the pool asking it (`id`, as its
 * conversation would name it), how many messages that instance had sent the pool before this one (`n`, from 0), and
 * the step whose exchange sent it (`step`, the element's id). A runner that draws keys its draw by it, so a
 * participant's draws repeat on a re-run whatever ids its messages carry. */
export type Asker = { id: string; n: number; step?: string };

/** The messages a claimed element's runner exchanges while it runs: one out along one of its flows, and those that came in. */
export type Talk = {
  send(line: { flow?: unknown; content?: unknown; id?: string; inReplyTo?: string }): void;
  /** The messages that have arrived along the flows into it since the last take. */
  take(): Message[];
  /** Resolves when a message may have arrived: the time to take again. */
  arrived(): Promise<void>;
};

/** The values a runner hands back from one hand-off, each binding stated explicitly. */
export type Handback = {
  /** The step's result, bound under its element's id; a pool's answer; at a gateway, what its conditions read. */
  result?: unknown;
  /** Values later steps read, by the id they are bound under: a data edge's target. */
  values?: Record<string, unknown>;
  /** Properties it wrote, scope by scope. */
  state?: Record<string, Record<string, unknown>>;
  /** The things it ran with (a package version, a model digest, the request as sent): kept for the record, never read as a value. */
  record?: Record<string, unknown>;
  durationMs?: number;
  /** A pool's runner leaves the message unanswered: nothing goes back, and the step that asked waits on, as it would
   * for a participant who never replies, until a boundary event of an activity around it ends the wait (its timer). */
  noReply?: boolean;
  /** The BPMN error a failed hand-off throws: an error boundary event naming an error of this `errorCode` catches it,
   * and so does one naming none. */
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
  /** Before an activity runs: `skipped` when its record stands, else what to say about the record it supersedes. A
   * `live` activity never skips. Its notes are logged under the step's own line. */
  activity(id: string, live: boolean, note: Note): { skipped: boolean; run?: string; superseded?: string };
  /** A gateway's recorded decision, when it may be replayed: the flow it took, and the run that took it. */
  decision(id: string): { flow: string; run: string } | undefined;
  /** An activity ran: what it made is re-made, so what reads it runs again. */
  ran(id: string): void;
  /** A value the walk itself re-made (a list pass's collected outputs). */
  remade(id: string): void;
};

export type Host = {
  /** The runner that claims an element, by name, and whether its claim is live: a live element never skips or replays. */
  claim(id: string): { name: string; live: boolean } | undefined;
  /** Hands a claimed element, or one `message` to a pool a runner plays (with its `conversation`, when the pool
   * remembers), to its runner: the run's values in, what the
   * runner hands back out, and the element's `attributes` with their placeholders resolved. A failure rejects, with a
   * {@link HandoffError} when something had been bound first. `signal` aborts when a timer at a boundary event ends
   * the activity the hand-off is in: the host stops it. */
  perform(id: string, values: Record<string, unknown>, step: { attributes: Record<string, unknown>; message?: Message; conversation?: Conversation; asker?: Asker; talk?: Talk; note: Note; signal?: AbortSignal }): Promise<Handback>;
  /** Resolves `ms` from now, for the timer event `at`, unless `signal` aborts first. */
  wait(ms: number, signal: AbortSignal, at: string): Promise<void>;
  /** The time by the host's clock, in milliseconds since the epoch: what a timer's date is read against, and when a
   * step's record says it began. A host whose `wait` runs ahead of the machine's clock (a virtual one) says its time
   * here, so the two agree. The machine's own are `MACHINE` (./machine.ts). */
  clock(): number;
  /** A reading in milliseconds that only moves forward: a step's duration is the difference of two. The machine's is
   * finer than its clock and is never set back; a host with a clock of its own reads that. */
  stopwatch(): number;
  /** A number from 0 up to 1, for a draw no seed decides: an unseeded random gateway's, the order of an unseeded block. */
  random(): number;
  log: Note;
  /** A timestamp for a record, as the host writes them. */
  now(): string;
  reuse?: Reuse;
  /** Receives each event as it happens: the run's record, which the host keeps (packages/core/src/engine/record.ts). */
  record?(event: RunEvent): void;
  /** An activity's data outputs, once it is done: the host notes what it made. */
  outputs?(id: string, targets: string[], entry: Entry, note: Note): void;
  /** The walk is about to leave an element. */
  passed?(id: string): void;
  /** A pool's token moves into `to`: along a sequence flow when it took one, else it starts there, or leaves an
   * activity for its boundary event. The walk waits for it, so a host may show the move. `pool` names whose token. */
  moved?(to: string, along: string | undefined, pool: string): void | Promise<void>;
  /** A gateway the walk could not decide, because a condition could not be evaluated or a participant lacks the value
   * its allocation is stratified on: a dry run, where no step ran to bind what it reads, names the flow to take. A
   * conditional event whose condition does not hold asks too, with its own id as the one option: named, it passes. */
  decide?(gateway: string, flows: string[], error: Error): string | undefined;
  /** Free choice, for exploring every way a study can go: each decision the walk would make by data or by chance is
   * the host's instead, one of `options` at `at`. A gateway's flow (`<gateway>`, the flow ids; at an event-based
   * gateway, a timer or conditional branch's flow, or `message` for the first message), another pass of an activity
   * or another round of an ad-hoc sub-process (`<activity>:again`, `again` or `done`), the conditional boundary event a
   * finished activity takes (`<activity>:ends`, `none` or a boundary id). */
  choose?(at: string, options: string[]): string;
};

export type WalkOptions = {
  /** The run's seed: the study's, unless the run was given another; `null` runs unseeded whatever the study says. */
  seed?: string | number | null;
  /** The `state` tree the study carries from earlier runs. */
  state?: StateTree;
  maxSteps?: number;
  /** Walk each pool once, whatever its `participantMultiplicity`: a participant's session is one instance of its pool. */
  oneInstance?: boolean;
  /** Which instance of its pool that one is, 1-based (the browser's `?participant=`): a random gateway draws for it. */
  participant?: number;
  /** How many instances of a pool of several walk at once (1, one after another, by default). A run option, not the
   * protocol's: the instances, their draws and what each is sent are the same at any concurrency; the order they
   * arrive at a gateway, and so a block's places, is the run's, and its record keeps it. */
  concurrency?: number;
  /** The seeds of the random gateways that conceal their allocation (`seedDigest`), by gateway id, checked against
   * their digests beforehand (`concealedSeeds`). Such a gateway draws from its own seed instead of the run's. */
  concealed?: Record<string, string>;
};

/** A path stopped because another path of its scope ended the scope: it failed, left at a boundary event, or ended
 * the scope at a terminate end event. */
export class Cancelled extends Error {
  constructor() {
    super('stopped: another path ended its scope');
    this.name = 'Cancelled';
  }
}

/** A boundary event that interrupts its activity has happened: a timer ran out, a message came (`message`), an error
 * was thrown inside it, or a step in it failed. */
export type Due = { boundary: PlanElement; message?: Message };

/** An interrupting boundary event of a running activity happened: the walk leaves the activity for the event, with
 * the message the event caught (`caught`), if one did. */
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

/** One path of a pool's walk: a token, where it is, what it watches, what its pool last heard. A pool walks one path
 * until a split gives it more, each walking on its own until a join takes them back. */
export type Thread = {
  /** The process it walks. */
  pool: string;
  /** Which path it is, unique in the run; a pool's own thread, before any path starts, is ''. */
  path: string;
  depth: number;
  /** The activities it is inside, outermost first, each with the message flows into its interrupting boundary events
   * and those events, the interrupting events that have happened, and what stops the hand-offs inside it once one has. */
  watching: { activity: string; flows: Map<string, PlanElement>; due: Due[]; stop: AbortController }[];
  /** The scopes it walks in, outermost first: one aborts when another path of it failed, left it at a boundary event,
   * or ended it at a terminate end event, and every path still in it stops. */
  cancels: AbortSignal[];
  /** The message this pool last took from each other pool: what it sends back answers it. */
  heard: Map<string, string>;
  /** Which instance of the pool it walks, 1-based, and how often that instance has reached each random gateway. */
  participant: number;
  visits: Map<string, number>;
};

/** A line for the log, indented to the depth a pool's walk is at. */
export function logAt(host: Host, thread: Thread, event: string, message: string, detail?: Parameters<Note>[2]): void {
  host.log(event, `${'  '.repeat(thread.depth + 1)}${message}`, detail);
}

/** A hand-off's `record`, what the runner ran with (a package version, a model digest, the request as sent), merged
 * into its step's record entry and never read as a value; the walk's own keys stand. */
export function keepRecord(entry: Entry, handed: Handback): void {
  entry._runnerMs = handed.durationMs;
  const { record } = handed;
  if (!record || typeof record !== 'object' || Array.isArray(record)) return;
  for (const [key, value] of Object.entries(record)) if (!(key in entry)) entry[key] = value;
}
