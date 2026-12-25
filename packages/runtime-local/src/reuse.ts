import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { GATEWAY_TYPES, type Graph } from '@core/engine/graph';
import { writtenBy, type Note, type PlanElement, type Reuse, type RunEvent } from '@core/engine';
import { PLACEHOLDER } from '@core/placeholder';
import { KeptOutOfHistory, type RunRepo } from '@runtime-local/repository';
import type { ElementRecord } from '@runtime-local/stamps';

/* What a re-run reuses: WALK.md, "Re-runs". */

export function humanBytes(count: number): string {
  let size = count;
  for (const unit of ['B', 'KB', 'MB']) {
    if (size < 1024 || unit === 'MB') return unit === 'B' ? `${size.toFixed(0)} ${unit}` : `${size.toFixed(1)} ${unit}`;
    size /= 1024;
  }
  return `${size.toFixed(1)} GB`;
}

const targetsOf = (element: PlanElement): string[] => element.outputs.map((output) => output.target).filter((target): target is string => !!target);

const conditionsOf = (flows: PlanElement[]): string => flows.map((flow) => flow.condition?.body ?? '').join(' ');

export type ReuseOptions = {
  graph: Graph;
  /** The standing records the study carries, by element. */
  prior: Map<string, ElementRecord>;
  /** The events of the runs before this one. */
  recorded: readonly RunEvent[];
  repo: RunRepo;
  /** The run directory, where every artifact lives. */
  dir: string;
  /** Directories a boundary input may be staged from. */
  sources: string[];
  /** Undefined when `commit` has no readable study, null when its study lacks the element. */
  drawnAt(commit: string, id: string): string | undefined | null;
  /** One element as this run draws it. */
  drawn(id: string): string;
};

export class Records implements Reuse {
  /** The ids this run re-made: whatever reads one runs again. */
  readonly tainted = new Set<string>();
  /** What each recorded step wrote into the state, by the id its data edge targets: a skip gives it back. */
  private readonly written = new Map<string, Record<string, unknown>>();
  private demanded: Set<string> | undefined;
  private readonly pending = new Map<string, { stale: boolean; verdict?: string }>();
  private readonly names = new Map<string, string>();
  private readonly products = new Set<string>();
  private readonly options: ReuseOptions;

  constructor(options: ReuseOptions) {
    this.options = options;
    const { graph } = options;
    // Over-broad by design: a text touches an element when it names its id or its identifier-shaped name.
    for (const id of graph.walked) {
      const { name } = graph.elements[id];
      if (name && /^[A-Za-z_]\w*$/.test(name)) this.names.set(id, name);
      for (const target of targetsOf(graph.elements[id])) this.products.add(target);
      const written = this.valuesWritten(id);
      if (written) this.written.set(id, written);
    }
    this.demanded = this.planDemand();
  }

  get prior(): Map<string, ElementRecord> {
    return this.options.prior;
  }

  /** Undefined for a step without a record, and for one drawn to write the state when no event says what it wrote. */
  private valuesWritten(id: string): Record<string, unknown> | undefined {
    const { graph, prior, recorded } = this.options;
    const record = prior.get(id);
    const targets = targetsOf(graph.elements[id]).filter((target) => graph.storeOf(target) || graph.propertyScope(target));
    const state = record && (targets.length > 0 ? writtenBy(recorded, id, record.when) : {});
    return state && Object.fromEntries(targets.flatMap((target) => {
      const declared = graph.propertyScope(target);
      const [held, name] = declared ? [state[declared.scope] ?? {}, declared.name] : [state, graph.storeOf(target)!];
      return name in held ? [[target, held[name]]] : [];
    }));
  }

  /** Whether only a run of `maker` gives `data` back: no file holds it, nor the runs' record. */
  private inMemory(data: string, maker: string): boolean {
    return !this.options.graph.uriOf(data) && !(data in (this.written.get(maker) ?? {}));
  }

  private mentions(text: string, id: string): boolean {
    const name = this.names.get(id);
    return text.includes(id) || (!!name && text.includes(name));
  }

  private dependencies(element: PlanElement): { sources: Set<string>; text: string } {
    const sources = new Set(element.inputs.map((input) => input.source));
    const texts = element.inputs.flatMap((input) => (input.transformation ? [input.transformation] : []));
    if (element.additionalArguments) {
      texts.push(element.additionalArguments);
      // What a placeholder cites, by its head: `{Play.trials}` reads Play.
      for (const [, cited] of element.additionalArguments.matchAll(PLACEHOLDER)) sources.add(cited.split('.')[0]);
    }
    return { sources, text: texts.join(' ') };
  }

  private staleInputs(element: PlanElement): boolean {
    if (this.tainted.size === 0) return false;
    const { sources, text } = this.dependencies(element);
    for (const id of this.tainted) {
      const name = this.names.get(id);
      if (sources.has(id) || this.mentions(text, id) || (name && sources.has(name))) return true;
    }
    return false;
  }

  /** A record naming no commit cannot be checked, and one whose writes no event holds cannot give them back: its step runs
   * once more and leaves one. */
  private staleSince(element: PlanElement, prior: ElementRecord | undefined): boolean {
    if (!prior) return false;
    const { graph, repo, drawn, drawnAt } = this.options;
    if (!prior.commit || !repo.active || !this.written.has(element.id)) return true;
    const { sources } = this.dependencies(element);
    const paths = [...new Set([...sources, ...targetsOf(element)].flatMap((id) => graph.uriOf(id) ?? []))].sort();
    if (paths.length > 0 && repo.changedSince(prior.commit, paths)) return true;
    const weighed = [element, ...(GATEWAY_TYPES.has(element.type) ? graph.outgoing.get(element.id) ?? [] : [])];
    return weighed.some(({ id }) => {
      const then = drawnAt(prior.commit!, id);
      return then === undefined || then !== drawn(id);
    });
  }

  /** Who has to run: taint spreads forward from what is gone; memory-only bindings pull backward. */
  private planDemand(): Set<string> | undefined {
    const { graph, prior, dir } = this.options;
    if (prior.size === 0) return undefined;
    const produced = new Map<string, string>();
    const depends = new Map<string, { sources: Set<string>; text: string }>();
    for (const id of graph.walked) {
      const element = graph.elements[id];
      for (const target of targetsOf(element)) produced.set(target, id);
      const read = this.dependencies(element);
      if (read.sources.size > 0 || read.text) depends.set(id, read);
    }
    const eats = (consumer: string, data: string): boolean => {
      const read = depends.get(consumer);
      return !!read && (read.sources.has(data) || this.mentions(read.text, data));
    };
    const lost = (id: string): boolean => { const uri = graph.uriOf(id); return !!uri && !existsSync(path.join(dir, uri)); };

    // Roots of the taint: what is gone or has changed since its record, and what has none, which runs only if reached.
    const changed: string[] = [];
    const unrecorded: string[] = [];
    for (const id of new Set([...depends.keys(), ...produced.values()])) {
      const element = graph.elements[id];
      if (!prior.has(id)) unrecorded.push(id);
      else if (targetsOf(element).some(lost) || this.staleSince(element, prior.get(id))) changed.push(id);
    }
    // Forward: a re-made output makes every recorded consumer stale, and stale re-runs taint on.
    const spread = (roots: string[]): Set<string> => {
      const tainting = new Set(roots);
      const forward = [...roots];
      while (forward.length > 0) {
        for (const target of targetsOf(graph.elements[forward.pop()!])) {
          for (const consumer of depends.keys()) {
            if (!tainting.has(consumer) && eats(consumer, target)) {
              tainting.add(consumer);
              forward.push(consumer);
            }
          }
        }
      }
      return tainting;
    };
    // Only a gateway that will evaluate (no decision to replay, once what changed is re-made) needs the memory-only values
    // its conditions read.
    const remade = new Set([...spread(changed)].flatMap((id) => [id, ...targetsOf(graph.elements[id])]));
    const pulled = new Set<string>();
    for (const id of graph.walked) {
      if (!GATEWAY_TYPES.has(graph.elements[id].type) || this.replayable(id, remade)) continue;
      const conditions = conditionsOf(graph.outgoing.get(id) ?? []);
      for (const [data, maker] of produced) if (this.inMemory(data, maker) && this.mentions(conditions, data)) pulled.add(maker);
    }
    // Backward: whoever binds a memory-only (or missing) input of a running element must run as well.
    const demanded = new Set<string>();
    const backward = [...spread([...changed, ...unrecorded]), ...pulled];
    while (backward.length > 0) {
      const id = backward.pop()!;
      if (demanded.has(id)) continue;
      demanded.add(id);
      for (const [data, maker] of produced) {
        if (!demanded.has(maker) && eats(id, data) && (lost(data) || this.inMemory(data, maker))) backward.push(maker);
      }
    }
    return demanded;
  }

  /** The record whose decision a gateway may replay: its flows are as drawn then, and no condition on them reads something
   * `tainted`. */
  private replayable(id: string, tainted: Set<string>): ElementRecord | undefined {
    const { graph } = this.options;
    const prior = this.prior.get(id);
    const conditions = conditionsOf(graph.outgoing.get(id) ?? []);
    if (!prior?.what || [...tainted].some((made) => this.mentions(conditions, made)) || this.staleSince(graph.elements[id], prior)) return undefined;
    return prior;
  }

  /** `skipped`, `invalid` (an artifact gone), `changed`, or `volatile` (a memory-only output someone needs). */
  private skipActivity(element: PlanElement, note: Note): string {
    const { graph, prior } = this.options;
    const targets = targetsOf(element);
    // Consumers load values themselves (partial runners, per hand-off): existence is enough here.
    try {
      for (const target of targets.filter((id) => graph.uriOf(id))) this.ensureArtifact(target, element.id, note);
    } catch (error) {
      if (error instanceof KeptOutOfHistory) throw error; // the history cannot give it back, and a run in its place may differ
      return 'invalid'; // a failed staging means a real run
    }
    // After the staging, so the comparison reads the artifacts as it and the history have left them.
    if (this.staleSince(element, prior.get(element.id))) return 'changed';
    // A memory-only output forces a re-run only when this run was found to need the value.
    const needed = !this.demanded || this.demanded.has(element.id);
    return needed && targets.some((target) => this.inMemory(target, element.id)) ? 'volatile' : 'skipped';
  }

  private ensureArtifact(id: string, producer: string, note: Note): void {
    const { graph, repo, dir } = this.options;
    const uri = graph.uriOf(id)!;
    const file = path.join(dir, uri);
    if (existsSync(file)) return;
    // The history is this runtime's cache: a lost output comes back from the commit that made it, not from a source
    // directory that may never have held it.
    if (repo.restore(uri, repo.commitForNode(producer))) {
      note('artifact.restored', `    ▤ restore ${uri}  ${humanBytes(statSync(file).size)}, from run history`);
      return;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    for (const directory of this.options.sources) {
      const source = path.join(directory, uri);
      // A resumed study lives in the repository, so the first source can name the very file being staged.
      if (source === file || !existsSync(source)) continue;
      copyFileSync(source, file);
      note('artifact.staged', `    ▤ stage ${uri}  ${humanBytes(statSync(file).size)}, from ${source}`);
      return;
    }
    throw new Error(`${uri} is in none of ${this.options.sources.join(', ')}`);
  }

  /** One the repository lacks now and holds after the hand-off was imported by this run. */
  absentInputs(id: string): Map<string, string> {
    const { graph, dir } = this.options;
    const { sources } = this.dependencies(graph.elements[id]);
    const absent = new Map<string, string>();
    for (const data of graph.walked) {
      const name = graph.plan.names[data];
      const uri = graph.uriOf(data);
      if ((sources.has(data) || (name && sources.has(name))) && uri && !this.products.has(data) && !existsSync(path.join(dir, uri))) {
        absent.set(data, uri);
      }
    }
    return absent;
  }

  // --- what the walk asks ---

  activity(id: string, live: boolean, note: Note): ReturnType<Reuse['activity']> {
    const element = this.options.graph.elements[id];
    const prior = this.prior.get(id);
    const stale = this.staleInputs(element);
    const verdict = prior && !stale && !live ? this.skipActivity(element, note) : undefined;
    if (verdict === 'skipped') return { skipped: true, run: prior!.run, values: this.written.get(id) };
    this.pending.set(id, { stale, verdict });
    return {
      skipped: false,
      superseded: stale && prior ? `run ${prior.run}'s record superseded — an input was re-made this run`
        : verdict === 'changed' ? `run ${prior!.run}'s record superseded — the step, or what it reads, is not what ${(prior!.commit ?? '?').slice(0, 8)} holds`
          : undefined,
    };
  }

  decision(id: string): { flow: string; run: string } | undefined {
    const prior = this.replayable(id, this.tainted);
    return prior && { flow: prior.what!, run: prior.run };
  }

  /** Taint what was re-made, so recorded consumers re-run too; a `volatile` re-run taints nothing. */
  ran(id: string): void {
    const { stale, verdict } = this.pending.get(id) ?? { stale: false };
    if (stale || verdict === 'invalid' || verdict === 'changed' || (!this.prior.has(id) && this.prior.size > 0)) {
      this.tainted.add(id);
      for (const target of targetsOf(this.options.graph.elements[id])) this.tainted.add(target);
    }
  }

  remade(id: string): void {
    this.tainted.add(id);
  }
}
