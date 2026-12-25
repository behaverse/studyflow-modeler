import { PLACEHOLDER } from '@core/placeholder';
import { Allocator } from '@core/engine/allocation';
import { afterConditions, chooseFlows, explored, splitTaken } from '@core/engine/gateways';
import { CONTAINER_TYPES, GATEWAY_TYPES, Graph, PASSTHROUGH_TYPES } from '@core/engine/graph';
import { Cancelled, HandoffError, Interrupted, Stuck, keepRecord, logAt, type Handback, type Host, type Message, type Note, type StateTree, type Thread, type WalkOptions } from '@core/engine/host';
import type { Expression, Plan, PlanElement } from '@core/engine/plan';
import type { Happening, RunEvent } from '@core/engine/record';
import { Post, type Branch, type Exchange } from '@core/engine/post';
import { completes, loopList, loopsAgain } from '@core/engine/loop';
import { Steps, type Entry } from '@core/engine/steps';
import { cycleOf, timerDelay } from '@core/engine/timer';
import { Values } from '@core/engine/values';

/* The one engine every runtime hosts. It executes nothing and does no I/O: claiming, performing, records and reuse are the host's. */

const bpmnType = (element: PlanElement): string => `bpmn:${element.type.charAt(0).toUpperCase()}${element.type.slice(1)}`;

const has = (element: PlanElement, definition: string): boolean => (element.events ?? []).includes(definition);

/** BPMN 2.0: an error boundary event always interrupts, whatever its `cancelActivity`. */
const interrupts = (boundary: PlanElement): boolean => boundary.attributes.cancelActivity !== 'false' || has(boundary, 'errorEventDefinition');

const conditionOf = (element: PlanElement): Expression | undefined => (has(element, 'conditionalEventDefinition') ? element.condition : undefined);

type Path = { at: string; thread: Thread };

/** An ad-hoc sub-process's `completionCondition`, read after each activity inside; `cancel` is `cancelRemainingInstances`. */
type Completion = { holds: () => boolean; cancel: boolean; held: boolean };

type Scope = {
  depth: number;
  tasks: Promise<void>[];
  running: Set<Path>;
  /** The tokens that have come to each join and wait there, with the path the last came along. */
  joins: Map<string, { arrived: number; thread: Thread }>;
  cancel: AbortController;
  /** The thing that ended the scope, a path's failure or a boundary event outside it; the scope's walk throws it. */
  failure?: unknown;
  /** Of the ad-hoc sub-process this scope is the inside of. */
  completion?: Completion;
};

/** An error as a boundary event catches it: the error an error end event throws, or the code a failure carries. */
type Thrown = { ref?: string; code?: string };

export class Walk {
  readonly graph: Graph;
  readonly steps: Steps;
  /** Never skips or replays: a live runner's element, one that exchanges messages, one that repeats. */
  readonly live = new Set<string>();
  readonly allocator: Allocator;

  private readonly host: Host;
  private readonly maxSteps: number;
  private readonly oneInstance: boolean;
  private readonly participant: number;
  private readonly concurrency: number;
  private readonly memory: Values;
  /** The values of each pool instance walking, by `<pool>#<instance>`: a pool of one walks the study's. */
  private readonly instances = new Map<string, Values>();
  private readonly post: Post;
  private readonly record: (happened: Happening, thread?: Thread) => void;
  private early: RunEvent[] | undefined = [];
  private paths = 0;
  /** The events an event-based gateway saw happen, by `<path> <event>`: the path passes each without waiting again. */
  private readonly fired = new Set<string>();

  constructor(plan: Plan, host: Host, options: WalkOptions = {}) {
    this.host = host;
    this.graph = new Graph(plan);
    this.steps = new Steps(host);
    // An event before the run begins waits for it, so the record starts where the host says the run started.
    const record = this.record = (happened: Happening, thread?: Thread): void => {
      const participant = thread && this.participantOf(thread);
      const event = { ...happened, ...(participant ? { participant } : {}), at: host.now() } as RunEvent;
      if (this.early) this.early.push(event);
      else host.record?.(event);
      // The change may make a condition a path waits for hold.
      this.post?.valuesChanged();
    };
    this.memory = new Values(this.graph, options.state ?? {}, record);
    this.post = new Post(this.graph, host, this.steps, (thread) => this.valuesOf(thread), record);
    this.maxSteps = options.maxSteps ?? 1000;
    this.oneInstance = options.oneInstance ?? false;
    this.participant = options.participant ?? 1;
    this.concurrency = Number.isInteger(options.concurrency) && options.concurrency! > 1 ? options.concurrency! : 1;
    this.allocator = new Allocator(this.graph, options, !!host.choose);

    const { graph } = this;
    // What exchanges messages is interaction and never skips; nor does what repeats, as a record keeps only the last
    // pass, whose outcome a replay would give every pass.
    const repeats = (id: string): boolean => graph.repeats(id)
      || (!this.oneInstance && graph.instancesOf(graph.poolOf(id)).instances > 1);
    for (const id of graph.walked) {
      const element = graph.elements[id];
      const claim = host.claim(id);
      const talks = (): boolean => { const { outgoing, incoming } = graph.exchange(element); return outgoing.length + incoming.length > 0; };
      if (claim?.live || graph.flowsIn.has(id) || graph.flowsOut.has(id) || element.type === 'eventBasedGateway'
        || (!claim && talks()) || repeats(id)) {
        this.live.add(id);
      }
    }
    for (const id of graph.participants.keys()) if (host.claim(id)?.live) this.live.add(id);
    // A data store lives for the whole study, a process's properties for one instance: a run restarts these from `value`.
    const note = this.note({ pool: '', path: '', depth: 0, watching: [], cancels: [], heard: new Map(), participant: 1, visits: new Map() });
    this.memory.startStores(note);
    for (const process of plan.processes) this.memory.startScope(process, note);
  }

  // --- the run ---

  async run(): Promise<void> {
    const { graph, host } = this;
    // The events from before the run began go to the record now, after the host's `started`.
    const early = this.early ?? [];
    this.early = undefined;
    for (const happened of early) host.record?.(happened);
    // A shared name cites nothing, which matters only where a placeholder cites it, so warn only then.
    const cited = citedNames(Object.values(graph.elements));
    const ambiguous = new Set(Object.values(graph.elements)
      .filter((element) => graph.walked.has(element.id) && element.name && /^[A-Za-z_]\w*$/.test(element.name) && !graph.plan.names[element.id])
      .map((element) => element.name!)
      .filter((name) => cited.has(name)));
    for (const name of [...ambiguous].sort()) {
      host.log('name.ambiguous', `  ${name} names more than one element, or is also an id: \`{${name}.…}\` cites nothing until it is unique`, { level: 'warning' });
    }
    const pools = graph.plan.processes;
    await Promise.all(pools.map(async (pool) => {
      try {
        await this.runPool(pool);
      } catch (error) {
        this.post.failed ??= error; // the first pool to fail ends the run; the others notice while waiting
      } finally {
        this.post.ended(pool);
      }
    }));
    if (this.post.failed !== undefined) throw this.post.failed;
  }

  /** The first instance to fail ends the pool once those walking have stopped; no further instance starts. */
  private async runPool(pool: string): Promise<void> {
    const { graph } = this;
    const { participant, instances: drawn } = graph.instancesOf(pool);
    const instances = this.oneInstance ? 1 : drawn;
    const entries = graph.entriesOf(pool);
    const thread = (instance: number): Thread => ({ pool, path: '', depth: 0, watching: [], cancels: [], heard: new Map(), participant: this.oneInstance ? this.participant : instance, visits: new Map() });
    const walkInstance = async (instance: number): Promise<void> => {
      const own = thread(instance);
      const values = instances > 1 ? this.memory.forInstance(pool) : undefined;
      if (values) {
        this.instances.set(`${pool}#${instance}`, values);
        // Which instance this is, for whatever runs inside: `state._meta.instance.<pool id>`, 1-based.
        values.instance(participant, instance);
        values.startScope(pool, this.note(own));
      }
      try {
        for (const entry of entries) await this.host.moved?.(entry.id, undefined, pool);
        await this.walk(entries, 0, own);
      } finally {
        this.instances.delete(`${pool}#${instance}`);
      }
    };
    let next = 1;
    const failures: unknown[] = [];
    const lane = async (): Promise<void> => {
      while (next <= instances && failures.length === 0 && this.post.failed === undefined) {
        const instance = next;
        next += 1;
        try {
          await walkInstance(instance);
        } catch (error) {
          failures.push(error);
          this.post.failed ??= error; // the instances still walking notice at their next wait
          this.post.notify();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, instances) }, lane));
    if (failures.length > 0) throw failures[0];
    // A flow from the participant to a step elsewhere ("All subjects complete") carries null once, after every
    // instance; one to another participant is the steps' own talk.
    for (const flow of graph.flowsOut.get(participant) ?? []) {
      if (!graph.participants.has(flow.attributes.targetRef)) await this.post.send(flow, null, thread(instances));
    }
  }

  /** Values are not scoped with it (BPMN §10.4.7); a path that fails, or leaves at an outer boundary event, stops the others. */
  private async walk(entries: PlanElement[], depth: number, thread: Thread, completion?: Completion): Promise<void> {
    const scope: Scope = { depth, tasks: [], running: new Set(), joins: new Map(), cancel: new AbortController(), completion };
    // The path walking into the scope waits for the paths inside it: they are its pool's walking paths meanwhile.
    if (thread.path) this.post.leave(thread.pool);
    try {
      for (const entry of entries) this.spawn(scope, entry, { ...thread, cancels: [...thread.cancels, scope.cancel.signal] });
      while (scope.tasks.length > 0) await Promise.all(scope.tasks.splice(0));
    } finally {
      if (thread.path) this.post.enter(thread.pool);
    }
    if (scope.failure !== undefined) throw scope.failure;
    if (thread.cancels.some((signal) => signal.aborted)) throw new Cancelled();
  }

  /** `joined` when it starts at a join its tokens have all come to. */
  private spawn(scope: Scope, element: PlanElement, thread: Thread, joined = false): void {
    const path: Path = { at: element.id, thread: { ...thread, path: `${thread.pool}#${this.paths += 1}`, watching: [...thread.watching] } };
    scope.running.add(path);
    this.post.enter(thread.pool);
    // It starts once the path that split has gone on, so the branches start in the order the flows are drawn.
    scope.tasks.push(Promise.resolve().then(() => this.walkPath(scope, path, element, joined))
      .catch((error) => this.end(scope, error))
      .finally(() => {
        scope.running.delete(path);
        this.post.leave(thread.pool);
        this.settle(scope);
      }));
  }

  /** No `error` when a path left at an outer boundary event or a terminate end event; a path a sibling stopped says nothing. */
  private end(scope: Scope, error?: unknown): void {
    if (error instanceof Cancelled) return;
    if (scope.cancel.signal.aborted) return;
    if (error !== undefined) scope.failure = error;
    scope.cancel.abort();
    this.post.notify();
  }

  /** A parallel join lets the last of its tokens on; an inclusive one the last that can come, once no other path can reach it. */
  private arrive(scope: Scope, join: PlanElement, path: Path): boolean {
    const waiting = scope.joins.get(join.id) ?? { arrived: 0, thread: path.thread };
    waiting.arrived += 1;
    waiting.thread = path.thread;
    const needed = (this.graph.incoming.get(join.id) ?? []).length;
    const done = join.type === 'parallelGateway'
      ? waiting.arrived >= needed
      : ![...scope.running].some((other) => other !== path && this.graph.reaches(other.at, join.id));
    if (!done) {
      scope.joins.set(join.id, waiting);
      return false;
    }
    if (join.type === 'parallelGateway' && waiting.arrived > needed) {
      waiting.arrived -= needed;
      scope.joins.set(join.id, waiting);
    } else {
      scope.joins.delete(join.id);
    }
    return true;
  }

  /** An inclusive join no path can reach lets its tokens on; a parallel join whose tokens can no longer all come stops the scope. */
  private settle(scope: Scope): void {
    if (scope.cancel.signal.aborted) return;
    for (const [id, waiting] of [...scope.joins]) {
      if ([...scope.running].some((path) => this.graph.reaches(path.at, id))) continue;
      const join = this.graph.elements[id];
      scope.joins.delete(id);
      if (join.type === 'inclusiveGateway') {
        this.spawn(scope, join, waiting.thread, true);
      } else {
        const needed = (this.graph.incoming.get(id) ?? []).length;
        this.end(scope, new Stuck(`${id}: a parallel join waits for a token along each of its ${needed} flows, and only ${waiting.arrived} can come`));
      }
    }
  }

  private async walkPath(scope: Scope, path: Path, first: PlanElement, joined: boolean): Promise<void> {
    const { graph, host } = this;
    const { depth } = scope;
    const thread = path.thread;
    thread.depth = depth;
    let steps = 0;
    let arriving = !joined;
    let element: PlanElement | undefined = first;
    while (element) {
      steps += 1;
      if (steps > this.maxSteps) throw new Error('step budget exhausted — is the flow cycling without an exit?');
      const { id, type } = element;
      path.at = id;
      if (scope.joins.size > 0) this.settle(scope);
      if (arriving) {
        this.valuesOf(thread).trace.push(id);
        this.valuesOf(thread).count(id);
        // An event's properties live for one visit, an activity's for one pass (`perform`).
        if (graph.properties.has(id) && (type === 'endEvent' || PASSTHROUGH_TYPES.has(type))) this.valuesOf(thread).startScope(id, this.note(thread));
      }
      this.post.checkInterrupt(thread);
      if (arriving && graph.joins(element) && !this.arrive(scope, element, path)) {
        this.log(thread, 'gateway.waiting', `◇ ${id}  (waiting for the paths it joins)`, { level: 'debug' });
        return;
      }
      arriving = true;
      const name = graph.nameOf(id);

      if (type === 'endEvent') {
        const entry = this.steps.begin(id, name, bpmnType(element));
        try {
          // A runner may claim the end too: its chance to fold what it started for the study.
          if (host.claim(id)) await this.executeViaRunner(element, entry, thread);
          await this.post.throwFrom(element, thread);
        } catch (error) {
          this.stopped(id, entry, error, thread, 'event');
        }
        this.steps.end(entry);
        this.record({ event: 'executed', id, entry }, thread);
        this.log(thread, 'event.reached', `● ${id}`);
        host.passed?.(id);
        // The innermost error boundary event that catches the error takes it; uncaught, it ends its own path, as BPMN
        // leaves it to the engine.
        const caught = has(element, 'errorEventDefinition') ? this.catcher(thread, { ref: element.errorRef }) : undefined;
        if (caught) throw new Interrupted(caught.activity, caught.boundary);
        // A terminate end event ends every path of its scope; any other ends its own.
        if (has(element, 'terminateEventDefinition')) this.end(scope);
        return;
      }
      if (type === 'complexGateway' && (graph.outgoing.get(id) ?? []).length > 1) {
        // Taking one flow would walk it as an exclusive gateway, which it is not.
        throw new Error(`${id}: a complex gateway goes by an activation rule the walk does not read. `
          + 'Make it an exclusive, inclusive or parallel gateway.');
      }
      let from: PlanElement = element;
      const condition = conditionOf(element);
      if (GATEWAY_TYPES.has(type) || type === 'parallelGateway') {
        this.log(thread, 'gateway.reached', `◇ ${id}`);
      } else if (type === 'boundaryEvent') {
        // A path from a boundary event that does not interrupt its activity: the event has happened.
        this.record({ event: 'executed', id }, thread);
        await host.moved?.(id, undefined, thread.pool);
        this.log(thread, 'event.reached', `○ ${id}  (beside ${element.attributes.attachedToRef})`);
      } else if (PASSTHROUGH_TYPES.has(type)) {
        const entry = this.steps.begin(id, name, bpmnType(element));
        const runner = host.claim(id);
        try {
          if (this.fired.delete(`${thread.path} ${id}`)) {
            // An event-based gateway took this branch because its timer ran out or its condition held.
            this.log(thread, 'event.waiting', `◐ ${id}  (happened at the gateway)`, { level: 'debug' });
          } else if (runner) {
            // An event a runner executes waits in its runner: a catch event until sensed, a start until it may begin.
            this.log(thread, 'event.waiting', `◐ ${id}  (waiting via ${runner.name})`);
            this.adopt(element, await this.handOff(id, this.valuesOf(thread).json(), thread), entry, thread);
            // The values it recorded meanwhile (a rest's resting state) go out along its data outputs.
            this.noteOutputs(element, entry, thread);
          } else if (graph.flowsIn.has(id)) {
            // A catch event a message flow reaches waits for that message; its content is the result.
            this.log(thread, 'event.waiting', `◐ ${id}  (waiting for a message)`);
            this.valuesOf(thread).store(id, (await this.post.receive(id, graph.flowsIn.get(id)!, thread)).content);
          } else if (element.timer) {
            const ms = this.timerMs(element, thread);
            this.log(thread, 'event.waiting', `◐ ${id}  (waiting ${ms}ms for its timer)`);
            await this.post.sleep(ms, id, thread);
          } else if (condition && !this.host.choose && !this.passes(element, condition, thread)) {
            // Exploring, and in a dry run where nothing binds what it reads, a conditional event passes.
            this.log(thread, 'event.waiting', `◐ ${id}  (waiting until ${condition.body} holds)`);
            const at = element;
            await this.post.until(id, () => this.holds(at, condition, thread), thread, `${id} waits until ${condition.body} holds`);
          }
          await this.post.throwFrom(element, thread);
        } catch (error) {
          this.stopped(id, entry, error, thread, 'event');
        }
        this.steps.end(entry);
        this.record({ event: 'executed', id, entry }, thread);
        this.log(thread, 'event.reached', `○ ${id}`);
      } else {
        // Once an ad-hoc sub-process's completion condition has held, what still runs inside it starts nothing new.
        if (scope.completion?.held) {
          this.log(thread, 'activity.skipped', `    ${id} does not start: the sub-process around it is complete`, { level: 'debug' });
          return;
        }
        const boundary = await this.perform(element, scope, thread);
        if (boundary) {
          this.valuesOf(thread).trace.push(boundary.id);
          this.valuesOf(thread).count(boundary.id);
          this.record({ event: 'executed', id: boundary.id }, thread);
          await host.moved?.(boundary.id, undefined, thread.pool);
          this.log(thread, 'event.reached', `○ ${boundary.id}  (ended ${id})`);
          from = boundary;
        } else if (scope.completion && !scope.completion.held && scope.completion.holds()) {
          scope.completion.held = true;
          this.log(thread, 'activity.completed', `    the completion condition holds after ${id}`);
          if (scope.completion.cancel) {
            this.end(scope);
            return;
          }
        }
      }
      // After `next`, so a gateway's decision is in its record entry too.
      const following = await this.next(from, thread);
      if (from === element) host.passed?.(id);
      for (const branch of following.slice(1)) this.spawn(scope, branch, thread);
      element = following[0];
    }
  }

  // --- activities ---

  /** Returns the interrupting boundary event it ended at, if any; each multi-instance pass's `outputDataItem` joins
   * the list stored into `loopDataOutputRef`. */
  private async perform(element: PlanElement, scope: Scope, thread: Thread): Promise<PlanElement | undefined> {
    const { graph } = this;
    const { id } = element;
    const { depth } = scope;
    const watched = this.watch(element, scope, thread);
    try {
      let passes = 0;
      const listed = this.host.choose ? undefined : loopList(element, graph, this.valuesOf(thread));
      const outputs: unknown[] = [];
      const completion = element.loop?.kind === 'multiInstance' && !this.host.choose ? element.loop.completion : null;
      while (listed ? passes < listed.items.length : loopsAgain(element, passes, this.valuesOf(thread), this.host)) {
        // A boundary event that happened before this pass ends the activity here.
        this.post.checkInterrupt(thread);
        passes += 1;
        if (passes > this.maxSteps) throw new Error(`${id}: loop budget exhausted — does its loop ever end?`);
        // Which pass this is, for whatever runs inside: `state._meta.instance.<id>`, 1-based.
        if (element.loop) this.valuesOf(thread).instance(id, passes);
        // A task's properties start each pass again, as a sub-process's do (`walkContainer`).
        if (!CONTAINER_TYPES.has(element.type) && graph.properties.has(id)) this.valuesOf(thread).startScope(id, this.note(thread));
        if (listed) {
          // The pass's item in the activity's own scope, `{C}` to the steps inside, and no output yet.
          if (listed.item) this.valuesOf(thread).set(id, listed.item, listed.items[passes - 1]);
          if (listed.output && listed.output in (this.valuesOf(thread).state[id] ?? {})) this.valuesOf(thread).set(id, listed.output);
        }
        const called = graph.callee(element);
        if (CONTAINER_TYPES.has(element.type) || called) await this.walkContainer(element, depth, thread, called);
        else await this.runActivity(element, thread);
        if (listed) outputs.push(listed.output ? this.valuesOf(thread).state[id]?.[listed.output] ?? null : null);
        if (completion && completes(element, completion, passes, listed?.items.length, this.valuesOf(thread), this.note(thread))) break;
      }
      if (listed?.into) {
        this.valuesOf(thread).store(listed.into, outputs);
        this.host.reuse?.remade(listed.into); // re-made each run, so a recorded step that reads it runs again
      }
      // The activity is done: an event at its boundary from now on no longer concerns it, and one that happened by now does.
      watched.close();
      this.post.checkInterrupt(thread, true);
    } catch (error) {
      if (error instanceof Interrupted && error.activity === id) {
        // Messages along its own flows now answer nothing it asks, so they go; the caught message is the event's value.
        this.post.discard(id);
        if (error.caught) this.valuesOf(thread).store(error.boundary.id, error.caught.content);
        return error.boundary;
      }
      throw error;
    } finally {
      watched.close();
      thread.watching.pop();
    }
    return this.conditionalBoundary(element, scope, thread);
  }

  /** A message is taken as it comes, whatever the activity is doing; a non-interrupting event starts a path beside it
   * each time it happens. */
  private watch(element: PlanElement, scope: Scope, thread: Thread): { close(): void } {
    const { graph } = this;
    const boundaries = graph.boundaries.get(element.id) ?? [];
    const outside: Thread = { ...thread, watching: [...thread.watching] };
    const watched: Thread['watching'][number] = {
      activity: element.id,
      flows: new Map(boundaries.filter(interrupts)
        .flatMap((boundary) => (graph.flowsIn.get(boundary.id) ?? []).map((flow): [string, PlanElement] => [flow.id, boundary]))),
      due: [],
      stop: new AbortController(),
    };
    thread.watching.push(watched);
    const closed = new AbortController();
    const happened = (boundary: PlanElement, message?: Message): void => {
      if (!interrupts(boundary)) {
        this.beside(scope, boundary, outside, message);
      } else if (watched.due.length === 0) {
        watched.due.push({ boundary, message });
        watched.stop.abort();
        this.post.notify(); // every wait inside the activity wakes to leave it
      }
    };
    const timers: AbortController[] = [];
    const arm = (boundary: PlanElement, fired: number): void => {
      timers.push(this.post.timer(this.timerMs(boundary, thread), boundary.id, () => {
        happened(boundary);
        // Exploring, one firing shows what a cycle does.
        const cycle = interrupts(boundary) || this.host.choose ? undefined : cycleOf(boundary.timer!);
        if (cycle && !closed.signal.aborted && fired + 1 < cycle.repeats) arm(boundary, fired + 1);
      }));
    };
    for (const boundary of boundaries) if (boundary.timer) arm(boundary, 0);
    const heard = boundaries.map((boundary) => ({ boundary, into: graph.flowsIn.get(boundary.id) ?? [] })).filter(({ into }) => into.length > 0);
    const listen = (): void => {
      for (const { boundary, into } of heard) {
        if (interrupts(boundary) && watched.due.length > 0) continue;
        for (let message = this.post.take(into, thread); message; message = interrupts(boundary) ? undefined : this.post.take(into, thread)) {
          happened(boundary, message);
        }
      }
    };
    if (heard.length > 0) {
      listen();
      void (async () => {
        while (!closed.signal.aborted) {
          await this.post.changed(closed.signal);
          if (!closed.signal.aborted) listen();
        }
      })();
    }
    return {
      close: () => {
        closed.abort();
        timers.forEach((timer) => timer.abort());
      },
    };
  }

  /** A path from a non-interrupting boundary event, in the activity's scope. */
  private beside(scope: Scope, boundary: PlanElement, thread: Thread, message?: Message): void {
    if (scope.cancel.signal.aborted) return;
    if (message) this.valuesOf(thread).store(boundary.id, message.content);
    this.spawn(scope, boundary, thread);
  }

  /** Read once the activity's bindings are adopted, so `unanswered > max_unanswered` sees what its data edge just wrote. */
  private conditionalBoundary(element: PlanElement, scope: Scope, thread: Thread): PlanElement | undefined {
    const conditional = (this.graph.boundaries.get(element.id) ?? []).filter((boundary) => conditionOf(boundary));
    let held: PlanElement[];
    if (this.host.choose && conditional.length > 0) {
      const chosen = this.host.choose(`${element.id}:ends`, ['none', ...conditional.map((boundary) => boundary.id)]);
      held = conditional.filter((boundary) => boundary.id === chosen);
    } else {
      held = conditional.filter((boundary) => {
        const { body, language } = boundary.condition!;
        const verdict = this.valuesOf(thread).evaluate({ body, language }, element.id) === true;
        this.log(thread, 'conditionExpression.evaluated', `    ${body} → ${verdict}  [${boundary.id}]`, { level: 'debug' });
        return verdict;
      });
    }
    for (const boundary of held) if (!interrupts(boundary)) this.beside(scope, boundary, thread);
    return held.find(interrupts);
  }

  private holds(element: PlanElement, condition: Expression, thread: Thread): boolean {
    return this.valuesOf(thread).evaluate(condition, element.id) === true;
  }

  /** Where nothing bound what the condition reads, a host that decides (a dry run) may pass it. */
  private passes(element: PlanElement, condition: Expression, thread: Thread): boolean {
    try {
      if (this.holds(element, condition, thread)) return true;
    } catch (error) {
      if (!this.host.decide) throw error;
    }
    return this.host.decide?.(element.id, [element.id], new Error(`${element.id} waits until ${condition.body} holds`)) === element.id;
  }

  /** A called process walks in the activity's place, its properties started afresh for each call. */
  private async walkContainer(element: PlanElement, depth: number, thread: Thread, called?: string): Promise<void> {
    const { graph } = this;
    const { id } = element;
    const entry = this.steps.begin(id, graph.nameOf(id), bpmnType(element));
    this.log(thread, 'activity.started', called ? `⊞ ${id}  (calls ${called})` : `⊞ ${id}`);
    this.valuesOf(thread).startScope(id, this.note(thread));
    try {
      if (called) {
        // A process running around this call would call itself without end.
        if (thread.watching.slice(0, -1).some(({ activity }) => graph.callee(graph.get(activity)) === called)) {
          throw new Error(`${id} calls ${called}, which this path is already inside: a process cannot call itself`);
        }
        this.valuesOf(thread).startScope(called, this.note(thread));
      }
      const entries = graph.entriesOf(called ?? id);
      if (element.type === 'adHocSubProcess') await this.walkAdHoc(element, entries, depth, thread);
      else await this.enter(entries, depth, thread);
    } catch (error) {
      if (error instanceof Interrupted) {
        entry.interruptedBy = error.boundary.id;
        this.steps.end(entry);
      } else if (error instanceof Cancelled) {
        this.steps.end(entry);
      } else {
        this.steps.fail(entry, error);
      }
      throw error;
    } finally {
      thread.depth = depth;
    }
    this.noteOutputs(element, entry, thread);
    this.steps.end(entry);
    this.log(thread, 'activity.finished', `  ${id} done in ${entry.durationMs}ms`, { level: 'debug' });
    this.record({ event: 'executed', id, entry }, thread);
  }

  private async enter(entries: PlanElement[], depth: number, thread: Thread, completion?: Completion): Promise<void> {
    for (const entry of entries) await this.host.moved?.(entry.id, undefined, thread.pool);
    await this.walk(entries, depth + 1, thread, completion);
  }

  /** BPMN leaves its activities in no order: a round starts them all at once, or in drawn order when Sequential; with
   * no `completionCondition`, one round ends it. */
  private async walkAdHoc(element: PlanElement, entries: PlanElement[], depth: number, thread: Thread): Promise<void> {
    const { completion } = element;
    // Exploring, another round is a choice, as another pass of a loop is.
    const done: Completion | undefined = completion && !this.host.choose
      ? { holds: () => this.holds(element, completion, thread), cancel: element.attributes.cancelRemainingInstances !== 'false', held: false }
      : undefined;
    const groups = element.attributes.ordering === 'Sequential' ? entries.map((entry) => [entry]) : [entries];
    for (let round = 1; ; round += 1) {
      if (round > this.maxSteps) throw new Error(`${element.id}: loop budget exhausted — does its completionCondition ever hold?`);
      for (const group of groups) {
        await this.enter(group, depth, thread, done);
        if (done?.held) return;
      }
      if (!completion) return;
      if (this.host.choose ? this.host.choose(`${element.id}:again`, ['again', 'done']) !== 'again' : done!.holds()) return;
    }
  }

  private async runActivity(element: PlanElement, thread: Thread): Promise<void> {
    const { graph, host } = this;
    const { id } = element;
    // A live element (an interactive runner's) never skips from a prior record.
    const noted: Parameters<Note>[] = [];
    const verdict = host.reuse?.activity(id, this.live.has(id), (...line) => noted.push(line));
    const replay = (): void => noted.forEach(([event, message, detail]) => this.log(thread, event, message, detail));
    if (verdict?.skipped) {
      this.log(thread, 'activity.skipped', `↻ ${id}  (outputs from run ${verdict.run})`);
      replay();
      // Given back before `reused`, so a later run finds these writes in this one's record as it finds a step's own.
      for (const [target, value] of Object.entries(verdict.values ?? {})) this.valuesOf(thread).store(target, value);
      this.record({ event: 'reused', id, run: verdict.run ?? '' }, thread);
      return;
    }
    this.log(thread, 'activity.started', `□ ${id}`);
    replay();
    if (verdict?.superseded) this.log(thread, 'activity.invalidated', `    ${verdict.superseded}`);
    const entry = this.steps.begin(id, graph.nameOf(id), bpmnType(element));
    try {
      await this.executeActivity(element, entry, thread);
    } catch (error) {
      if (error instanceof Interrupted) entry.interruptedBy = error.boundary.id;
      this.stopped(id, entry, error, thread, 'activity');
    }
    this.steps.end(entry);
    host.reuse?.ran(id);
    this.log(thread, 'activity.finished', `    ${id} done in ${entry.durationMs}ms`, { level: 'debug' });
    this.record({ event: 'executed', id, entry }, thread);
  }

  /** A caught failure is recorded without failing the run. Nothing is caught once the run is ending: a wait a failed
   * pool broke is no error of its step. */
  private stopped(id: string, entry: Entry, error: unknown, thread: Thread, kind: 'activity' | 'event' | 'gateway'): never {
    if (error instanceof Interrupted || error instanceof Cancelled) {
      this.steps.end(entry);
      throw error;
    }
    const caught = this.post.failed === undefined
      ? this.catcher(thread, { code: error instanceof HandoffError ? error.partial?.errorCode : undefined })
      : undefined;
    const { status } = this.steps;
    this.steps.fail(entry, error);
    this.log(thread, `${kind}.failed`, `    ${id}: ${(error as Error)?.name ?? 'Error'}: ${(error as Error)?.message ?? error}`, { level: 'error' });
    this.record({ event: 'failed', id, entry }, thread);
    if (!caught) throw error;
    entry.interruptedBy = caught.boundary.id;
    this.steps.status = status;
    throw new Interrupted(caught.activity, caught.boundary);
  }

  /** Innermost first: the step it performs, then the activities around it. */
  private catcher(thread: Thread, thrown: Thrown): { activity: string; boundary: PlanElement } | undefined {
    for (const { activity } of [...thread.watching].reverse()) {
      const boundary = (this.graph.boundaries.get(activity) ?? []).find((candidate) => has(candidate, 'errorEventDefinition') && this.catches(candidate, thrown));
      if (boundary) return { activity, boundary };
    }
    return undefined;
  }

  /** BPMN: one naming no error catches every error; one naming an error catches it and any other of its `errorCode`. */
  private catches(boundary: PlanElement, thrown: Thrown): boolean {
    if (!boundary.errorRef || thrown.ref === boundary.errorRef) return true;
    const code = (ref: string | undefined): string | undefined => (ref ? this.graph.elements[ref]?.attributes.errorCode || undefined : undefined);
    const caught = code(boundary.errorRef);
    return caught !== undefined && caught === (thrown.code ?? code(thrown.ref));
  }

  private async executeActivity(element: PlanElement, entry: Entry, thread: Thread): Promise<void> {
    const { graph } = this;
    const { implementation } = element.attributes;
    if (implementation) entry.implementation = implementation;

    // A claimed element is its runner's whole job: the walk executes nothing itself.
    if (this.host.claim(element.id)) return this.executeViaRunner(element, entry, thread);
    const { scope, outgoing, incoming } = graph.exchange(element);
    if (outgoing.length + incoming.length > 0) {
      // Unclaimed, an activity sends its data inputs along each flow out, then takes the next message in as its result.
      for (const flow of outgoing) await this.post.send(flow, this.valuesOf(thread).inputsOf(element), thread, { inReplyTo: this.post.answering(flow, thread), step: element.id });
      if (incoming.length > 0) this.valuesOf(thread).bind(element, (await this.post.receive(scope, incoming, thread)).content);
      return;
    }
    if (implementation) {
      const scheme = implementation.includes('://') ? implementation.split('://', 1)[0] : implementation;
      throw new Error(`no partial runner claims ${element.id} (${implementation}): `
        + `no plugin in reach declares ${scheme}:// elements (or a studyflow-${scheme} on PATH)`);
    }
    this.log(thread, 'implementation.missing', '    (no implementation — nothing to call)', { level: 'warning' });
  }

  private async executeViaRunner(element: PlanElement, entry: Entry, thread: Thread): Promise<void> {
    const { graph, host } = this;
    const { id } = element;
    const runner = host.claim(id)!;
    entry.implementation = element.attributes.implementation || `runner://${runner.name}`;
    this.log(thread, 'runner.called', `    → the ${runner.name} runner takes this element`);
    const talking = graph.messageScope(id);
    const talks = graph.flowsIn.has(talking) || graph.flowsOut.has(talking);
    const talk = talks ? this.post.talk(id, talking, thread) : undefined;
    try {
      const handed = await this.handOff(id, this.valuesOf(thread).json(), thread, talk);
      await talk?.delivered(); // what it sent last is answered before the walk goes on
      this.adopt(element, handed, entry, thread);
    } catch (error) {
      // The values a failed hand-off had bound before it failed are kept: the step fails, its work is not lost.
      if (error instanceof HandoffError && error.partial) this.adopt(element, error.partial, entry, thread);
      // A pool it asked could not answer: its hand-off was stopped, and the step fails with the pool's failure.
      const unanswered = error instanceof Interrupted || error instanceof Cancelled ? undefined : talk?.failed();
      throw unanswered ?? error;
    }
    this.noteOutputs(element, entry, thread);
  }

  /** `_meta` stays the walk's, and what the Parameters wired into a sub-process set stays as set. */
  private adopt(element: PlanElement, handed: Handback, entry: Entry, thread: Thread): void {
    const memory = this.valuesOf(thread);
    keepRecord(entry, handed);
    for (const [scope, written] of Object.entries(handed.state ?? {})) {
      // A data store is one value, under its own id.
      if (this.graph.storeOf(scope) === scope) {
        memory.setStore(scope, written);
        continue;
      }
      if (scope === '_meta' || !written || typeof written !== 'object') continue;
      const held = (memory.state[scope] ??= {});
      const fixed = [...(this.graph.readonly.get(scope) ?? [])].filter((name) => name in written && JSON.stringify(written[name]) !== JSON.stringify(held[name])).sort();
      if (fixed.length > 0) {
        throw new Error(`${element.id} writes ${fixed.join(', ')}, which the Parameters wired into ${scope} set, so nothing inside it writes them`);
      }
      for (const [name, value] of Object.entries(written)) memory.set(scope, name, value);
    }
    for (const [key, value] of Object.entries(handed.values ?? {})) memory.store(key, value);
    if (handed.result !== undefined) memory.bind(element, handed.result, new Set(Object.keys(handed.values ?? {})));
  }

  /** An interrupting boundary event, a path ending the scope or a failed pool stops it; the walk leaves whatever it had done. */
  private async handOff(id: string, values: Record<string, unknown>, thread: Thread, talk?: Exchange): Promise<Handback> {
    const handoff = new AbortController();
    const stops = [...thread.watching.map(({ stop }) => stop.signal), ...thread.cancels];
    const abort = (): void => handoff.abort();
    talk?.onFailure(abort);
    for (const signal of stops) {
      if (signal.aborted) handoff.abort();
      else signal.addEventListener('abort', abort, { once: true });
    }
    try {
      const attributes = this.valuesOf(thread).resolved(this.graph.get(id)!);
      return await this.host.perform(id, values, { attributes, talk, note: this.note(thread), signal: handoff.signal });
    } finally {
      for (const signal of stops) signal.removeEventListener('abort', abort);
      this.post.checkInterrupt(thread, true);
    }
  }

  /** How long a timer event waits, its `{placeholders}` read from the run's values. */
  private timerMs(element: PlanElement, thread: Thread): number {
    const read = (text: string | undefined): string | undefined =>
      text?.replace(PLACEHOLDER, (_cited, path: string) => String(this.valuesOf(thread).evaluate({ body: path, language: null }, element.id)));
    const { duration, date, cycle } = element.timer!;
    try {
      return timerDelay({ duration: read(duration), date: read(date), cycle: read(cycle) }, this.host.clock());
    } catch (error) {
      throw new Error(`${element.id}: ${(error as Error).message}`);
    }
  }

  /** A sub-process carries its own edges, so a dataset the steps inside fill is generated by the sub-process. */
  private noteOutputs(element: PlanElement, entry: Entry, thread: Thread): void {
    const targets = element.outputs.map((output) => output.target).filter((target): target is string => !!target);
    if (targets.length > 0) entry.generated = targets;
    this.host.outputs?.(element.id, targets, entry, this.note(thread));
  }

  // --- flows and gateways ---


  /** Counted like a visit, so a node is reached as often as its incoming flows are taken. */
  private async follow(flow: PlanElement, thread: Thread): Promise<PlanElement | undefined> {
    this.valuesOf(thread).count(flow.id);
    const target = this.graph.get(flow.attributes.targetRef);
    if (target) await this.host.moved?.(target.id, flow.id, thread.pool);
    return target;
  }

  /** One element, or at a split the first of each branch taken. */
  private async next(element: PlanElement, thread: Thread): Promise<PlanElement[]> {
    const { graph, host } = this;
    const { id } = element;
    const flows = graph.outgoing.get(id) ?? [];
    const along = async (taken: PlanElement[]): Promise<PlanElement[]> => {
      const targets: PlanElement[] = [];
      for (const flow of taken) {
        const target = await this.follow(flow, thread);
        if (target) targets.push(target);
      }
      return targets;
    };
    if (flows.length === 0) return [];
    if (element.type === 'parallelGateway') return along(flows);
    if (!GATEWAY_TYPES.has(element.type)) {
      if (flows.length === 1) return along(flows);
      const conditional = flows.filter((flow) => flow.condition);
      const held = host.choose
        ? (conditional.length > 0 ? chooseFlows(host, id, conditional, true) : [])
        : conditional.filter((flow) => this.valuesOf(thread).evaluate(flow.condition!, id) === true);
      return along(splitTaken(element, flows, held));
    }

    // A clean gateway replays its decision (same inputs, same seed, same verdict); a live or inclusive one decides again.
    const prior = this.live.has(id) || element.type === 'inclusiveGateway' ? undefined : host.reuse?.decision(id);
    const replayed = prior && flows.find((flow) => flow.id === prior.flow);
    if (prior && replayed) {
      this.log(thread, 'gateway.replayed', `↻ ${id} → ${prior.flow}  (decision from run ${prior.run})`);
      this.record({ event: 'reused', id, run: prior.run, flow: prior.flow }, thread);
      return along([replayed]);
    }
    const entry = this.steps.begin(id, graph.nameOf(id), bpmnType(element));

    const take = (taken: PlanElement[], how: string, marks: Record<string, unknown> = {}): Promise<PlanElement[]> => {
      entry.taken = taken.length === 1
        ? { sequenceFlow: taken[0].id, name: taken[0].name, how, ...marks }
        : { sequenceFlows: taken.map((flow) => flow.id), how, ...marks };
      this.steps.end(entry);
      this.log(thread, 'sequenceFlow.taken', `    ${how} → ${taken.map((flow) => flow.id).join(', ')}`);
      this.record({ event: 'executed', id, ...(taken.length === 1 ? { flow: taken[0].id } : {}), entry }, thread);
      return along(taken);
    };
    /** A decision the walk cannot read (a condition, a factor) is the host's to make, else the gateway fails. */
    const decide = (error: unknown): Promise<PlanElement[]> => {
      const chosen = host.decide?.(id, flows.map((flow) => flow.id), error as Error);
      const decided = flows.find((flow) => flow.id === chosen);
      if (decided) return take([decided], 'decided by the host');
      return this.stopped(id, entry, error, thread, 'gateway');
    };

    if (element.type === 'eventBasedGateway') {
      try {
        let branches = flows.map((flow) => this.branchOf(id, flow, thread));
        const at = (branch: Branch): Promise<PlanElement[]> => {
          // The branch's timer ran out or its condition held: its event has happened, and the path passes it.
          this.fired.add(`${thread.path} ${branch.at}`);
          return take([branch.flow], branch.ms === undefined ? 'condition' : 'timer', branch.ms === undefined ? { condition: true } : { timer: true });
        };
        // Exploring, a timer or a condition comes first, or the first message does.
        const quick = branches.filter((branch) => !branch.into);
        if (host.choose && quick.length > 0) {
          const chosen = host.choose(id, [...quick.map((branch) => branch.flow.id), ...(quick.length < branches.length ? ['message'] : [])]);
          const branch = quick.find((candidate) => candidate.flow.id === chosen);
          if (branch) return await at(branch);
          branches = branches.filter((candidate) => candidate.into);
        }
        this.log(thread, 'event.waiting', `    (waiting for the first event along ${flows.length} branches)`);
        const { flow, fired } = await this.post.race(id, branches, thread);
        if (fired) return await at(branches.find((branch) => branch.flow === flow)!);
        return await take([flow], 'first message', { message: true });
      } catch (error) {
        this.stopped(id, entry, error, thread, 'gateway');
      }
    }

    if (host.choose && flows.length > 1) return take(explored(host, element, flows), 'chosen');

    const allocation = this.allocator.allocations.get(id);
    if (allocation) {
      const arrival = this.allocator.arrive(element, thread);
      let levels: string[];
      try {
        levels = allocation.factors.map((factor) => this.levelOf(factor, element, thread));
      } catch (error) {
        return decide(error);
      }
      const { arm, place } = this.allocator.deal(arrival, levels, () => this.host.random());
      // With instances walking at once the order of arrival is the run's, so the record keeps each place.
      return take([flows[arm]], 'drawn', { random: true, participant: thread.participant, place });
    }

    const held: PlanElement[] = [];
    try {
      let bindings: Record<string, unknown> = {};
      const runner = host.claim(id);
      if (runner) {
        // The runner samples what the conditions read (`face_count`).
        this.log(thread, 'runner.called', `    ${runner.name} samples for ${id}`);
        const sampled = await this.handOff(id, this.valuesOf(thread).json(), thread);
        keepRecord(entry, sampled);
        bindings = (sampled.result as Record<string, unknown>) || {};
        if (Object.keys(bindings).length > 0) entry.bindings = bindings;
      }
      for (const flow of flows) {
        if (!flow.condition) continue;
        const verdict = this.valuesOf(thread).evaluate(flow.condition, id, bindings);
        ((entry.conditionExpressions ??= []) as unknown[]).push({
          sequenceFlow: flow.id, conditionExpression: flow.condition.body, held: verdict === true,
        });
        this.log(thread, 'conditionExpression.evaluated', `    ${flow.condition.body} → ${verdict === true}  [${flow.id}]`, { level: 'debug' });
        if (verdict !== true) continue;
        // An exclusive gateway takes the first flow whose condition holds; an inclusive one, every one.
        if (element.type !== 'inclusiveGateway') return take([flow], flow.condition.body);
        held.push(flow);
      }
    } catch (error) {
      return decide(error);
    }
    const fallback = afterConditions(element, flows, held);
    if (fallback) return take(fallback.taken, fallback.how, fallback.marks);
    const dead = new Error(`${id}: no condition held, and there is no default flow or single flow without a condition`);
    // With no flow to take the gateway has failed, and an error boundary event around it catches that as any failure.
    if (this.post.failed === undefined && this.catcher(thread, {})) this.stopped(id, entry, dead, thread, 'gateway');
    entry.status = 'stuck';
    this.steps.end(entry);
    this.steps.status = 'error';
    throw dead;
  }

  private branchOf(gateway: string, flow: PlanElement, thread: Thread): Branch {
    const target = this.graph.get(flow.attributes.targetRef);
    const at = target?.id ?? flow.attributes.targetRef ?? '';
    const into = this.graph.flowsIn.get(at);
    if (into?.length) return { flow, at, into };
    if (target?.timer) return { flow, at, ms: this.timerMs(target, thread) };
    const condition = target ? conditionOf(target) : undefined;
    if (target && condition) return { flow, at, holds: () => this.passes(target, condition, thread) };
    throw new Error(`${gateway}: an event-based gateway waits for the first event of its branches, and ${at} has none to wait for. `
      + 'Start each branch with a catch event or a receive task a message flow reaches, a timer catch event, or a conditional catch event.');
  }

  /** What `{factor}` cites at the gateway. */
  private levelOf(factor: string, gateway: PlanElement, thread: Thread): string {
    const value = this.valuesOf(thread).cite(factor, gateway.id);
    if (value === undefined) {
      throw new Error(`'${gateway.name || gateway.id}' balances its arms on '${factor}', which participant ${thread.participant} `
        + 'does not have on reaching it: a step before the gateway (a screening) writes it.');
    }
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  private valuesOf(thread: Thread): Values {
    return this.instances.get(`${thread.pool}#${thread.participant}`) ?? this.memory;
  }

  /** A pool of one, and a pool's own message once its instances have ended, name none. */
  private participantOf(thread: Thread): string | undefined {
    if (!this.instances.has(`${thread.pool}#${thread.participant}`)) return undefined;
    return `${this.graph.instancesOf(thread.pool).participant}#${thread.participant}`;
  }

  private log(thread: Thread, event: string, message: string, detail?: Parameters<Note>[2]): void {
    logAt(this.host, thread, event, message, detail);
  }

  private note(thread: Thread): Note {
    return (event, message, detail) => this.log(thread, event, message, detail);
  }

  /** Ends the run from outside (the person stopped it): every wait fails, and each pool stops at its next step. */
  abort(reason: Error): void {
    this.post.failed ??= reason;
    this.post.notify();
  }

  // --- what a host reads and writes of the run's values ---

  /** The flows whose messages were sent this run and never taken. */
  untaken(): string[] {
    return this.post.untaken();
  }

  /** The `state` tree: `state.<scope>.<property>`, and `state._meta`, the walk's own. */
  get state(): StateTree {
    return this.memory.state;
  }

  /** The value each element produced this run, by id. */
  get values(): ReadonlyMap<string, unknown> {
    return this.memory.held;
  }

  /** The JSON-able shadow of the run's values, with the state tree under `state`: what a runner is handed. */
  jsonValues(): Record<string, unknown> {
    return this.memory.json();
  }

  /** A value under an element's id, or under a name no scope declares. */
  store(id: string, value: unknown): void {
    this.memory.store(id, value);
  }

  /** A value under `name` in `scope`, declared there or not: what a host keeps that no scope declares. */
  set(scope: string, name: string, value: unknown): void {
    this.memory.set(scope, name, value);
  }

  /** A value under a property's name, into the innermost scope around `from` that declares it; that scope, if any. */
  write(name: string, value: unknown, from: string): string | undefined {
    return this.memory.write(name, value, from);
  }

  inScope(id: string): Record<string, unknown> {
    return this.memory.inScope(id);
  }
}

/** The first segment of every `{placeholder}` the elements write: the names a study cites. */
function citedNames(elements: PlanElement[]): Set<string> {
  const cited = new Set<string>();
  const read = (text: unknown): void => {
    for (const value of Array.isArray(text) ? text : [text]) {
      if (typeof value !== 'string') continue;
      for (const match of value.matchAll(PLACEHOLDER)) cited.add(match[1].split('.')[0]);
    }
  };
  for (const element of elements) {
    read(element.name);
    Object.values(element.attributes).forEach(read);
    read(element.additionalArguments);
    for (const extension of element.extensions) Object.values(extension.attributes).forEach(read);
    read(element.condition?.body);
  }
  return cited;
}
