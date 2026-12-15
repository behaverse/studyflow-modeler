import { BPMN } from '@core/constants';
import type { Graph } from '@core/engine/graph';
import { Cancelled, HandoffError, Interrupted, Stuck, keepRecord, logAt, type Asker, type Conversation, type Host, type Message, type Talk, type Thread } from '@core/engine/host';
import type { PlanElement } from '@core/engine/plan';
import type { Happening } from '@core/engine/record';
import type { Steps } from '@core/engine/steps';
import type { Values } from '@core/engine/values';

/** The schema's default `memoryWindow`. */
const WINDOW = 20;

/** The result of a pool's turn when its runner left the message unanswered. */
const WITHHELD = Symbol('withheld');

/** The result of a pool's turn when its runner failed: the failure the step that asked fails with. */
class Unanswerable {
  readonly failure: HandoffError;

  constructor(failure: HandoffError) {
    this.failure = failure;
  }
}

export type Exchange = Talk & {
  /** Resolves once every message the element sent is delivered or answered, and rejects when a pool it asked failed. */
  delivered(): Promise<unknown>;
  failed(): unknown;
  /** Calls `then` when a pool the element asked fails, or at once when one already has. */
  onFailure(then: () => void): void;
};

/** A branch of an event-based gateway: a message along `into`, a timer after `ms`, or a condition that `holds`. */
export type Branch = { flow: PlanElement; at: string; into?: PlanElement[]; ms?: number; holds?: () => boolean };

/** `ready` says whether a wait that a change of values may end would end now. */
type Waiting = { what: string; ready?: () => boolean };

/** A message waits in its flow's mailbox for the step that takes it; one sent to a pool a runner plays is that runner's to answer. */
export class Post {
  private readonly mail = new Map<string, Message[]>();
  private readonly waiting = new Set<() => void>();
  private readonly poolsDone = new Set<string>();
  private readonly serving = new Map<string, Promise<unknown>>();
  /** The exchanges each conversation with a pool that remembers has had this run. */
  private readonly turns = new Map<string, number>();
  /** The messages each instance has sent each pool a runner plays, whatever the pool remembers. */
  private readonly asked = new Map<string, number>();
  /** When every path of every pool still walking waits, no message will come. */
  private readonly walking = new Map<string, number>();
  private readonly blocked = new Map<string, Map<string, Waiting>>();
  /** Waits a condition ends: while there are any, a change of the run's values wakes every wait. */
  private conditions = 0;
  /** By the path that sent it: a wait along a `noReply` flow holds, though the pool sends nothing more, until something around it ends it. */
  private readonly withheld = new Map<string, Set<string>>();
  /** Timers running: a wait none of them ends is stuck only once they have all run out or stopped. */
  private timers = 0;
  private sent = 0;
  /** The reason the run is ending, once a pool failed or the run was stopped: every wait fails with it. */
  failed: unknown;
  private readonly graph: Graph;
  private readonly host: Host;
  private readonly steps: Steps;
  /** The values a thread reads: its pool instance's. */
  private readonly valuesOf: (thread: Thread) => Values;
  private readonly record: (happened: Happening, thread?: Thread) => void;

  constructor(graph: Graph, host: Host, steps: Steps, valuesOf: (thread: Thread) => Values, record: (happened: Happening, thread?: Thread) => void = () => undefined) {
    this.graph = graph;
    this.host = host;
    this.steps = steps;
    this.valuesOf = valuesOf;
    this.record = record;
  }

  /** A pool's walk has ended: it sends nothing more. */
  ended(pool: string): void {
    this.poolsDone.add(pool);
    this.notify();
  }

  /** A path of `pool` starts walking, or a path waiting for the paths of a scope inside it walks on. */
  enter(pool: string): void {
    this.walking.set(pool, (this.walking.get(pool) ?? 0) + 1);
  }

  /** A path ends, or waits for the paths of a scope inside it: the rest of the pool may all be waiting. */
  leave(pool: string): void {
    this.walking.set(pool, (this.walking.get(pool) ?? 1) - 1);
    this.checkStuck();
  }

  /** A pool between its instances, with no path walking, is not waiting; while a timer runs, its event may yet end a wait. */
  private checkStuck(): void {
    const pools = this.graph.plan.processes.filter((pool) => !this.poolsDone.has(pool));
    const ready = (waiting: Waiting): boolean => {
      try {
        return waiting.ready?.() === true;
      } catch {
        return false; // a condition that cannot be read fails its own wait, when it wakes
      }
    };
    const stuck = (pool: string): boolean => (this.walking.get(pool) ?? 0) > 0
      && [...(this.blocked.get(pool)?.values() ?? [])].filter((waiting) => !ready(waiting)).length >= this.walking.get(pool)!;
    if (this.failed !== undefined || this.timers > 0 || pools.length === 0 || !pools.every(stuck)) return;
    this.failed = new Stuck(`the pools wait for each other: ${pools.flatMap((pool) => [...this.blocked.get(pool)!.values()].map(({ what }) => what)).join('; ')}`);
    this.notify();
  }

  notify(): void {
    for (const wake of [...this.waiting]) wake();
  }

  valuesChanged(): void {
    if (this.conditions > 0) this.notify();
  }

  /** Resolves when anything a wait may depend on changes, or once `signal` aborts. */
  changed(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const wake = (): void => {
        this.waiting.delete(wake);
        signal?.removeEventListener('abort', wake);
        resolve();
      };
      if (signal?.aborted) return resolve();
      this.waiting.add(wake);
      signal?.addEventListener('abort', wake, { once: true });
    });
  }

  /** A runner playing the target pool answers back along the pool's flow; its failure rejects the send. */
  async send(flow: PlanElement, content: unknown, thread: Thread, options: { id?: string; inReplyTo?: string; step?: string } = {}): Promise<void> {
    const { graph, host } = this;
    const target = flow.attributes.targetRef ?? '';
    const message: Message = { id: options.id ?? `${flow.id}.${this.sent += 1}`, flow: flow.id, content };
    if (options.inReplyTo) message.inReplyTo = options.inReplyTo;
    logAt(this.host, thread, 'message.sent', `    ✉ ${flow.attributes.sourceRef} → ${target}  [${message.id}]`, { level: 'debug' });
    this.record({ event: 'sent', message }, thread);
    const pool = graph.participants.get(target);
    if (pool && host.claim(target)) return this.serve(pool, flow, message, thread, options.step);
    if (pool && !pool.attributes.processRef) {
      logAt(this.host, thread, 'message.unplayed', `    ✉ no runner plays ${pool.name || target}, so ${message.id} goes unanswered`, { level: 'warning' });
    }
    const box = this.addressed(flow, thread);
    this.mail.set(box, [...(this.mail.get(box) ?? []), message]);
    this.notify();
  }

  /** A step of its own, one at a time per pool (a robot does one thing at a time); each asking instance is answered
   * on a line of its own. */
  private async serve(pool: PlanElement, flow: PlanElement, message: Message, thread: Thread, step?: string): Promise<void> {
    const { graph, host } = this;
    const name = pool.name || pool.id;
    const entry = this.steps.begin(pool.id, name, BPMN.Participant);
    entry.message = message.id;
    const conversation = this.conversationOf(pool, thread);
    const by = this.askerOf(pool, thread);
    const asker: Asker = { id: by, n: this.asked.get(by) ?? 0, ...(step ? { step } : {}) };
    this.asked.set(by, asker.n + 1);
    const line = this.graph.instancesOf(thread.pool).instances > 1 ? `${pool.id}#${thread.participant}` : pool.id;
    const turn = (this.serving.get(line) ?? Promise.resolve()).then(async () => {
      try {
        const asked = conversation && { ...conversation, turn: this.turns.get(conversation.id) ?? 0 };
        const values = this.valuesOf(thread);
        const answered = await host.perform(pool.id, values.json(), { attributes: values.resolved(pool), message, conversation: asked, asker, note: (event, text, detail) => logAt(this.host, thread, event, text, detail) });
        // An exchange that failed is no part of the conversation.
        if (asked) this.turns.set(asked.id, asked.turn + 1);
        keepRecord(entry, answered);
        if (answered.noReply) {
          entry.unanswered = true;
          logAt(this.host, thread, 'message.withheld', `    ${name} leaves ${message.id} unanswered`);
          return WITHHELD;
        }
        const reply = answered.result ?? null;
        if (typeof reply === 'string') entry.reply = reply.slice(0, 2000); // what the pool said, kept with the run's records
        logAt(this.host, thread, 'message.answered', `    ✉ ${name} answered ${message.id}`);
        return reply;
      } catch (error) {
        entry.status = 'error';
        entry.error = { type: (error as Error)?.name ?? 'Error', message: String((error as Error)?.message ?? error).slice(0, 400) };
        const failure = `${name} could not answer ${message.id}: ${(error as Error)?.message ?? error}`;
        logAt(this.host, thread, 'message.unanswered', `    ✉ ${failure}`, { level: 'error' });
        const errorCode = error instanceof HandoffError ? error.partial?.errorCode : undefined;
        return new Unanswerable(new HandoffError(failure, errorCode ? { errorCode } : undefined));
      }
    });
    this.serving.set(line, turn);
    const reply = await turn;
    this.steps.end(entry);
    this.record({ event: 'answered', id: pool.id, entry }, thread);
    if (reply instanceof Unanswerable) throw reply.failure;
    const flows = graph.flowsOut.get(pool.id) ?? [];
    const sender = flow.attributes.sourceRef ?? '';
    const back = flows.find((candidate) => candidate.attributes.targetRef === sender)
      ?? flows.find((candidate) => graph.poolOf(candidate.attributes.targetRef ?? '') === graph.poolOf(sender));
    if (reply === WITHHELD) {
      if (back) this.withheld.set(thread.path, new Set([...(this.withheld.get(thread.path) ?? []), back.id]));
      this.notify();
      return;
    }
    if (back) await this.send(back, reply, thread, { inReplyTo: message.id });
  }

  /** One per asking instance, so a model sees only its own subject's messages; the innermost sub-process naming a
   * `memory` overrides the actor's. */
  private conversationOf(pool: PlanElement, thread: Thread): Omit<Conversation, 'turn'> | undefined {
    const scoped = [...thread.watching].reverse().map(({ activity }) => this.graph.get(activity)?.memory).find((memory) => memory);
    const memory = scoped ?? pool.memory;
    if (memory !== 'conversation' && memory !== 'window') return undefined;
    const id = this.askerOf(pool, thread);
    return memory === 'window' ? { id, window: pool.memoryWindow ?? WINDOW } : { id };
  }

  /** `<pool> with <asking pool> #<instance>`. */
  private askerOf(pool: PlanElement, thread: Thread): string {
    const { participant } = this.graph.instancesOf(thread.pool);
    const instance = (this.valuesOf(thread).state._meta?.instance as Record<string, number> | undefined)?.[participant];
    return `${pool.id} with ${participant}${instance ? ` #${instance}` : ''}`;
  }

  /** A message at a boundary event around it, a failed pool, or senders with nothing left to send end the wait. */
  async receive(id: string, flows: PlanElement[], thread: Thread): Promise<Message> {
    try {
      for (;;) {
        this.checkInterrupt(thread);
        const message = this.take(flows, thread);
        if (message) return message;
        this.expectMore(id, flows, thread);
        await this.waitFor(thread, `${id} waits along ${flows.map((flow) => flow.id).join(', ')}`);
      }
    } finally {
      // Whatever the path waited for along a flow its message was left unanswered on, it waits no more.
      this.withheld.delete(thread.path);
    }
  }

  /** What this pool sends back to the sender's pool answers the message taken. */
  take(flows: PlanElement[], thread: Thread): Message | undefined {
    for (const flow of flows) {
      const message = this.next(flow.id, thread, (messages) => messages.shift());
      if (message) {
        thread.heard.set(this.graph.poolOf(flow.attributes.sourceRef ?? ''), message.id);
        return message;
      }
    }
    return undefined;
  }

  /** A conditional event's wait, read again each time the run's values change. */
  async until(id: string, holds: () => boolean, thread: Thread, what: string): Promise<void> {
    this.conditions += 1;
    try {
      for (;;) {
        this.checkInterrupt(thread);
        if (this.failed !== undefined) throw new Error(`${id}: the run ended while it waited`);
        if (holds()) return;
        await this.waitFor(thread, what, holds);
      }
    } finally {
      this.conditions -= 1;
    }
  }

  private async waitFor(thread: Thread, what: string, ready?: () => boolean): Promise<void> {
    const blocked = this.blocked.get(thread.pool) ?? new Map<string, Waiting>();
    this.blocked.set(thread.pool, blocked);
    blocked.set(thread.path, { what, ready });
    // Heard before the check, so a run this very wait leaves stuck wakes it too, when it is the only one waiting.
    const changed = this.changed();
    this.checkStuck();
    try {
      await changed;
    } finally {
      blocked.delete(thread.path);
    }
  }

  /** Left at a boundary event: the messages waiting along its flows go unread, its instances' mailboxes too. */
  discard(activity: string): void {
    for (const flow of this.graph.flowsIn.get(activity) ?? []) {
      for (const box of [...this.mail.keys()]) if (box === flow.id || box.startsWith(`${flow.id}@`)) this.mail.delete(box);
    }
  }

  /** An answer to a pool of several instances is the asking instance's alone (`<flow>@<instance>`), so concurrent
   * instances never take each other's. */
  private addressed(flow: PlanElement, thread: Thread): string {
    const target = this.graph.poolOf(flow.attributes.targetRef ?? '');
    return target === thread.pool && this.graph.instancesOf(target).instances > 1 ? `${flow.id}@${thread.participant}` : flow.id;
  }

  /** The mailboxes a thread takes from along a flow: its instance's own first, then the flow's. */
  private boxes(flow: string, thread: Thread): string[] {
    return this.graph.instancesOf(thread.pool).instances > 1 ? [`${flow}@${thread.participant}`, flow] : [flow];
  }

  private next(flow: string, thread: Thread, pick: (messages: Message[]) => Message | undefined): Message | undefined {
    const box = this.boxes(flow, thread).find((candidate) => this.mail.get(candidate)?.length);
    return box === undefined ? undefined : pick(this.mail.get(box)!);
  }

  untaken(): string[] {
    return [...new Set([...this.mail].filter(([, messages]) => messages.length > 0).map(([box]) => box.split('@')[0]))];
  }

  /** Waiting messages go first, in branch order, then a timer, then a condition. A message stays for its step to take;
   * `fired` says the event already happened. */
  async race(gateway: string, branches: Branch[], thread: Thread): Promise<{ flow: PlanElement; fired: boolean }> {
    const messages = branches.filter((branch) => branch.into);
    const conditions = branches.filter((branch) => branch.holds);
    const waiting = (): string[] => messages.flatMap(({ into }) => into!).map((flow) => flow.id);
    let rang: Branch | undefined;
    const timers = branches.filter((branch) => branch.ms !== undefined)
      .map((branch) => this.timer(branch.ms!, branch.at, () => { rang ??= branch; }));
    const ready = (): boolean => messages.some(({ into }) => into!.some((flow) => this.next(flow.id, thread, (queued) => queued[0])))
      || conditions.some((branch) => branch.holds!());
    if (conditions.length > 0) this.conditions += 1;
    try {
      for (;;) {
        this.checkInterrupt(thread);
        const first = messages.find(({ into }) => into!.some((flow) => this.next(flow.id, thread, (queued) => queued[0])));
        if (first) return { flow: first.flow, fired: false };
        if (rang) return { flow: rang.flow, fired: true };
        const held = conditions.find((branch) => branch.holds!());
        if (held) return { flow: held.flow, fired: true };
        if (timers.length + conditions.length === 0) this.expectMore(gateway, messages.flatMap(({ into }) => into!), thread);
        else if (this.failed !== undefined) throw new Error(`${gateway}: the run ended while it waited`);
        const what = [
          ...(messages.length > 0 ? [`a message along ${waiting().join(', ')}`] : []),
          ...conditions.map((branch) => `${branch.at} to hold`),
          ...(timers.length > 0 ? ['a timer'] : []),
        ];
        await this.waitFor(thread, `${gateway} waits for ${what.join(', or ')}`, ready);
      }
    } finally {
      timers.forEach((timer) => timer.abort());
      if (conditions.length > 0) this.conditions -= 1;
    }
  }

  /** Throws when no message will come along `flows`. */
  private expectMore(id: string, flows: PlanElement[], thread: Thread): void {
    if (this.failed !== undefined) throw new Error(`${id}: no message will come, another pool failed`);
    // A pool with no process only answers, and its answer is here already; one with a process may send until its walk
    // ends; a withheld answer is waited for.
    const withheld = this.withheld.get(thread.path);
    const spent = (flow: PlanElement): boolean => {
      const source = flow.attributes.sourceRef ?? '';
      const pool = this.graph.poolOf(source);
      if (withheld?.has(flow.id)) return false;
      return this.poolsDone.has(pool) || (pool === source && this.graph.participants.has(source));
    };
    if (flows.every(spent)) throw new Stuck(`${id} waits along ${flows.map((flow) => flow.id).join(', ')}, and nothing is left to send`);
  }

  answering(flow: PlanElement, thread: Thread): string | undefined {
    return thread.heard.get(this.graph.poolOf(flow.attributes.targetRef ?? ''));
  }

  /** `then` once `ms` have passed by the host's clock, unless the returned controller aborts first. */
  timer(ms: number, at: string, then: () => void): AbortController {
    const stop = new AbortController();
    let running = true;
    const done = (): void => {
      if (running) this.timers -= 1;
      running = false;
    };
    this.timers += 1;
    stop.signal.addEventListener('abort', done, { once: true });
    void this.host.wait(ms, stop.signal, at).then(() => {
      if (stop.signal.aborted) return;
      done();
      then();
      // Every wait wakes, and one that still waits asks again whether the run is stuck.
      this.notify();
    });
    return stop;
  }

  /** A timer event's wait; a boundary event around it, or a failed pool, ends it early. */
  async sleep(ms: number, at: string, thread: Thread): Promise<void> {
    let due = false;
    const stop = this.timer(ms, at, () => { due = true; });
    try {
      while (!due) {
        this.checkInterrupt(thread);
        if (this.failed !== undefined) throw new Error(`${at}: the run ended while its timer ran`);
        await this.changed();
      }
    } finally {
      stop.abort();
    }
  }

  /** Throws when another path ended the scope or an interrupting boundary event happened, innermost first; unless
   * `timersOnly`, a message waiting at one is taken here. */
  checkInterrupt(thread: Thread, timersOnly = false): void {
    if (thread.cancels.some((signal) => signal.aborted)) throw new Cancelled();
    for (const { activity, flows, due, stop } of [...thread.watching].reverse()) {
      if (due.length === 0 && !timersOnly) {
        for (const [flow, boundary] of flows) {
          const message = this.take([this.graph.elements[flow]], thread);
          if (!message) continue;
          due.push({ boundary, message });
          stop.abort();
          break;
        }
      }
      if (due.length > 0) throw new Interrupted(activity, due[0].boundary, due[0].message);
    }
  }

  /** A throw or end event sends a message along each flow out of it, carrying nothing but its arrival. */
  async throwFrom(element: PlanElement, thread: Thread): Promise<void> {
    for (const flow of this.graph.flowsOut.get(element.id) ?? []) {
      await this.send(flow, null, thread, { inReplyTo: this.answering(flow, thread), step: element.id });
    }
  }

  /** `talking` is the element itself, or the enclosing sub-process or pool whose flows it inherits. */
  talk(id: string, talking: string, thread: Thread): Exchange {
    const sending: Promise<void>[] = [];
    let failure: unknown;
    let stop = (): void => undefined;
    const out = new Map((this.graph.flowsOut.get(talking) ?? []).map((flow) => [flow.id, flow]));
    const into = (this.graph.flowsIn.get(talking) ?? []).map((flow) => flow.id);
    return {
      send: (line) => {
        const flow = typeof line?.flow === 'string' ? out.get(line.flow) : undefined;
        if (!flow) {
          logAt(this.host, thread, 'message.misrouted', `    ✉ ${id} sent ${JSON.stringify(line).slice(0, 80)} along none of its flows`, { level: 'warning' });
          return;
        }
        const delivery = this.send(flow, line.content ?? null, thread, { id: line.id, inReplyTo: line.inReplyTo, step: id });
        // A pool that could not answer stops the hand-off that asked it, which then fails with the pool's failure.
        delivery.catch((error) => {
          failure ??= error;
          stop();
        });
        sending.push(delivery);
      },
      take: () => into.flatMap((flow) => this.boxes(flow, thread).flatMap((box) => this.mail.get(box)?.splice(0) ?? [])),
      arrived: () => this.changed(),
      delivered: () => Promise.all(sending),
      failed: () => failure,
      onFailure: (then) => {
        stop = then;
        if (failure !== undefined) then();
      },
    };
  }
}
