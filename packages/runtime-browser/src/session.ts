import { BPMN } from '@core/constants';
import { Graph, Walk, type Handback, type Host, type Message, type PlanElement, type RunEvent, type StateTree } from '@core/engine';
import { evaluateFeel } from '@core/expression/feel';
import { findByFlowNode, waitsForTime } from '@runner/nodes/registry';
import type { Job } from '@runner/jobs';
import type { AnyNodeDefinition } from '@runner/nodes/types';
import type { Studyflow } from '@runner/studyflow';

/** Core's `MACHINE`, in a page. */
export type Machine = Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'>;

export type SessionContext = {
  seed?: number;
  /** Which instance of its pool this session is (`?participant=`), 1 when not given. */
  participant?: number;
  variables?: Record<string, unknown>;
  agentId?: string;
  sessionId?: string;
  onDiagnostic?: (message: string) => void;
  /** A timer (a timer event's wait, or a boundary timer) ended the screen on show; the page drops it. */
  onExpired?: (id: string) => void;
};

/** A step the page refused (declined consent): the run stops, unless the step has an error boundary event. */
export class Aborted extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'Aborted';
  }
}

const STUDYFLOW_URI = 'https://w3id.org/studyflow/core';

/** The pools the person at the page plays: each message to one is a screen, and its answer the reply. */
export function peopleOf(elements: Record<string, PlanElement>): Set<string> {
  return new Set(Object.values(elements).filter((element) => {
    if (element.type !== 'participant' || element.attributes.processRef) return false;
    const actor = element.extensions.find((extension) => extension.namespace === STUDYFLOW_URI && extension.type === 'actor');
    return (actor?.attributes.actorType ?? 'human') === 'human' && !actor?.attributes.implementation;
  }).map((element) => element.id));
}

/** An answer, or the trials of a step cut off: the properties and data stores that take it whole, and the record's length
 * before they do. */
type Given = { step: string; into: { scope: string; name?: string }[]; since: number };

/** One participant's run in the page, the host of core's walk: a claimed step's hand-off is its screen. */
export class Session {
  studyflow: Studyflow;
  agentId?: string;
  sessionId?: string;

  private readonly walk: Walk;
  private readonly graph: Graph;
  private readonly nodes: readonly AnyNodeDefinition[];
  private readonly machine: Machine;
  private readonly jobs = new Map<string, Job>();
  /** Timer events' screens, shown while the walk waits. */
  private readonly waits = new Map<string, Job>();
  private readonly undeclared = new Set<string>();
  private readonly given: Given[] = [];
  private readonly onDiagnostic?: (message: string) => void;
  private readonly onExpired?: (id: string) => void;
  private readonly people: Set<string>;
  private readonly events: RunEvent[] = [];
  private readonly now = (): string => new Date(this.machine.clock()).toISOString();
  /** The step on screen: the scope a value it publishes is written from. */
  private serving: string | undefined;
  private replied: unknown = null;
  private show: (id: string, job: Job | undefined, signal?: AbortSignal) => Promise<unknown> = () => Promise.reject(new Error('the session is not running'));
  /** One screen at a time: a step on a parallel path waits for the one on screen. */
  private turn: Promise<unknown> = Promise.resolve();
  private refuse: (reason: string) => void = () => undefined;

  constructor(studyflow: Studyflow, nodes: readonly AnyNodeDefinition[], machine: Machine, context: SessionContext = {}) {
    this.studyflow = studyflow;
    this.nodes = nodes;
    this.machine = machine;
    this.agentId = context.agentId;
    this.sessionId = context.sessionId;
    this.onDiagnostic = context.onDiagnostic;
    this.onExpired = context.onExpired;

    const { elements, processes } = studyflow.plan;
    const graph = this.graph = new Graph(studyflow.plan);
    this.people = peopleOf(elements);
    for (const node of studyflow.flowNodes.values()) {
      // A sub-process ends where its end event is: the screen that closes a session is the study's own end.
      if (node.type === BPMN.EndEvent && !processes.includes(elements[node.id]?.parent ?? '')) continue;
      const definition = findByFlowNode(nodes, node);
      // A step with no screen of its own that exchanges messages does so through the walk, not a Continue button.
      const exchanged = graph.exchange(elements[node.id]);
      if (definition && 'fallback' in definition.match && exchanged.outgoing.length + exchanged.incoming.length > 0) continue;
      const job = (definition?.toJob(node) as Job | null | undefined) ?? undefined;
      if (job) (waitsForTime(node) ? this.waits : this.jobs).set(node.id, job);
      else if (definition) this.diagnose(`'${node.id}' (${definition.type}) has nothing to run; step skipped`);
    }
    const host: Host = {
      ...machine,
      claim: (id) => (this.jobs.has(id) ? { name: this.jobs.get(id)!.type, live: true } : this.people.has(id) ? { name: 'person', live: true } : undefined),
      perform: async (id, _values, { message, asker, signal }) => {
        const job = message ? this.messageJob(id, message) : undefined;
        const shown = this.turn.then(() => {
          if (signal?.aborted) throw new Aborted('its time ran out');
          return this.show(id, job, signal);
        });
        this.turn = shown.catch(() => undefined);
        const replied = await shown;
        if (message) {
          // The step that asked writes the reply; the record has it even when that step has nowhere to write it.
          if (replied !== null) this.given.push(this.answerOf(asker?.step ?? id));
          return { result: replied };
        }
        return replied === null ? {} : this.handback(studyflow.plan.elements[id], replied);
      },
      wait: (ms, signal, at) => this.wait(ms, signal, at),
      record: (event) => this.events.push(event),
      log: (_event, message, detail) => {
        if (detail?.level === 'warning' || detail?.level === 'error') this.diagnose(message.trim());
      },
      now: this.now,
    };
    // A session is one participant: one instance of its pool, whatever the pool's multiplicity.
    this.walk = new Walk(studyflow.plan, host, { seed: context.seed, participant: context.participant, state: structuredClone(studyflow.state), oneInstance: true });
    for (const [name, value] of Object.entries(context.variables ?? {})) this.setVariable(name, value);
  }

  /** Writes to the nearest scope around the step that declares `name`, else to the study, reported as undeclared. */
  setVariable(name: string, value: unknown): void {
    const [root] = this.studyflow.plan.processes;
    const since = this.events.length;
    const scope = this.walk.write(name, value, this.serving ?? root);
    // With no step on screen it is a value the link sets.
    if (this.serving) this.given.push({ step: this.serving, into: [{ scope: scope ?? root, name }], since });
    if (scope) return;
    this.undeclared.add(name);
    this.walk.store(name, value);
    this.walk.set(root, name, value);
  }

  /** Whether its draws go by the participant's number, which its link must then give. */
  get byNumber(): boolean {
    return this.walk.allocator.byNumber;
  }

  /** Never written back to the file by this runtime. */
  getState(): StateTree {
    return this.walk.state;
  }

  /** The values in scope of the step on screen, by name; between steps, the study's own. */
  getVariables(): Record<string, unknown> {
    const [root] = this.studyflow.plan.processes;
    const kept = Object.fromEntries([...this.undeclared].map((name) => [name, this.walk.state[root]?.[name]]));
    return { ...kept, ...this.walk.inScope(this.serving ?? root) };
  }

  getUndeclaredVariables(): string[] {
    return [...this.undeclared];
  }

  /** The steps with an answer that `getVariables()` lacks: nothing takes it whole, its variable was written again or
   * belongs to a sub-process, or the step was cut off with trials recorded. */
  getLeftOut(): string[] {
    const [root] = this.studyflow.plan.processes;
    const stands = ({ into, since }: Given): boolean => into.length > 0 && into.every(({ scope, name }) => {
      const writes = this.events.slice(since).filter((event) => event.event === 'wrote'
        && ('store' in event ? event.store === scope : event.scope === scope && event.name === name));
      return writes.length === 1 && (scope === root || !!this.graph.storeOf(scope));
    });
    return [...new Set(this.given.filter((answer) => !stands(answer)).map(({ step }) => step))];
  }

  /** The events so far, as a local run keeps them in `events.jsonl`, and what the steps' tools recorded. */
  getRecord(): readonly RunEvent[] {
    return this.events;
  }

  /** Keeps what a step's tool records of its own work (a trial, say) in the run's record. It names its step, as it may come
   * once the next one is on screen. */
  record(id: string, record: unknown): void {
    this.events.push({ event: 'recorded', at: this.now(), id, record });
  }

  /** The answer of the screen on show: for a message, the reply its sender gets; for a step, its result. */
  answer(reply: unknown): void {
    this.replied = reply;
  }

  /** Each data output gets the result, narrowed by its edge's `transformation`, as a runner's is. */
  private handback(element: PlanElement, result: unknown): Handback {
    const values: Record<string, unknown> = {};
    for (const { target, transformation } of element.outputs) {
      if (!target) continue;
      if (!transformation) {
        values[target] = result;
        continue;
      }
      // FEEL over `result` and the scope, as the walk narrows its own steps' results.
      const { value, error } = evaluateFeel(transformation, { ...this.walk.inScope(element.id), result });
      if (error) {
        // The step fails, so its answer is written nowhere.
        this.given.push({ step: element.id, into: [], since: this.events.length });
        throw new Error(`${element.id}: ${error}`);
      }
      values[target] = value;
    }
    this.given.push(this.answerOf(element.id));
    return { result, values };
  }

  /** The answer the walk is about to write along the data outputs of `step`. */
  private answerOf(step: string): Given {
    // A formula keeps a part of it.
    const whole = (this.studyflow.plan.elements[step]?.outputs ?? []).filter(({ transformation }) => !transformation);
    const into = whole.flatMap(({ target }) => {
      const store = this.graph.storeOf(target);
      return (store ? { scope: store } : this.graph.propertyScope(target ?? '')) ?? [];
    });
    return { step, into, since: this.events.length };
  }

  /** A timer event's screen shows the wait until its time, or an enclosing boundary event, ends it; the screen never
   * ends the wait. */
  private wait(ms: number, signal: AbortSignal, at: string): Promise<void> {
    const waited = this.machine.wait(ms, signal, at);
    const job = this.waits.get(at);
    if (job) {
      const until = this.machine.clock() + ms;
      const over = new AbortController();
      const end = (): void => over.abort();
      signal.addEventListener('abort', end, { once: true });
      void waited.then(end);
      // Its turn may come after its time, when the screen before it outlasted the wait: it is then not shown.
      const shown = this.turn.then(() => (over.signal.aborted ? undefined : this.show(at, { ...job, until } as Job, over.signal)));
      this.turn = shown.catch(() => undefined);
    }
    return waited;
  }

  private messageJob(pool: string, message: Message): Job {
    const { model } = this.studyflow;
    const element = model.get(pool) ?? { type: BPMN.Participant, id: pool };
    const node = { id: pool, type: BPMN.Participant, element, model, parameters: {} };
    const job = findByFlowNode(this.nodes, node)?.toJob(node) as Job | null | undefined;
    if (!job) throw new Error(`the page has no screen to answer a message to '${element.name || pool}'`);
    return { ...job, message } as unknown as Job;
  }

  /** Asking for the next job says the screen is done; leaving the loop ends the run. */
  async *traverse(): AsyncGenerator<Job, void, void> {
    let shown: (() => void) | undefined;
    const offered: (Job | Error | null)[] = [];
    let wake: (() => void) | undefined;
    const offer = (next: Job | Error | null): void => { offered.push(next); wake?.(); };
    this.show = (id, job, signal) => new Promise((resolve, reject) => {
      const since = this.events.length;
      this.serving = id;
      this.replied = null;
      shown = () => { this.serving = undefined; resolve(this.replied); };
      this.refuse = (reason) => {
        this.serving = undefined;
        // No answer holds the trials it recorded, not even that of the step done again.
        if (this.events.slice(since).some((event) => event.event === 'recorded' && event.id === id)) this.given.push({ step: id, into: [], since });
        reject(new Aborted(reason));
      };
      signal?.addEventListener('abort', () => { this.refuse('its time ran out'); this.onExpired?.(id); }, { once: true });
      offer(job ?? this.jobs.get(id)!);
    });
    const { now } = this;
    this.events.push({ event: 'started', at: now(), run: this.sessionId ?? 'session', state: structuredClone(this.walk.state), stamp: { action: 'executed', when: now(), run: this.sessionId } });
    const finish = (status: 'ok' | 'error'): void => { this.events.push({ event: 'finished', at: now(), status }); };
    this.walk.run().then(
      () => { finish('ok'); offer(null); },
      (error) => { finish('error'); offer(error instanceof Error ? error : new Error(String(error))); },
    );
    try {
      for (;;) {
        while (offered.length === 0) await new Promise<void>((resolve) => { wake = resolve; });
        const next = offered.shift()!;
        if (next === null) return;
        if (next instanceof Error) throw next;
        yield next;
        shown?.();
      }
    } finally {
      this.walk.abort(new Error('the session ended'));
    }
  }

  /** Fails the step on screen: it leaves by its error boundary event, else the run stops. */
  abort(reason: string): void {
    this.refuse(reason);
  }

  private diagnose(message: string): void {
    this.onDiagnostic?.(message);
    if (!this.onDiagnostic) console.warn(`[studyflow] ${message}`);
  }
}
