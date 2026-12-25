import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { GATEWAY_TYPES, type Graph } from '@core/engine/graph';
import { Ledger } from '@core/engine/ledger';
import { thingOf } from '@core/engine/reads';
import type { Note, PlanElement, Reuse, RunEvent } from '@core/engine';
import { stepsToRepeat } from '@runtime-local/demand';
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

export type ReuseOptions = {
  graph: Graph;
  /** The walk's: what never skips or replays. */
  live: ReadonlySet<string>;
  /** The standing records the study carries, by element. */
  prior: Map<string, ElementRecord>;
  /** The events of the runs before this one. */
  recorded: readonly RunEvent[];
  /** The commit the last of them started from, whose study it walked. */
  redone: string | undefined;
  /** This run's, each added as it happens. */
  events: readonly RunEvent[];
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
  private readonly ledger: Ledger;
  /** How many of this run's events the ledger has heard. */
  private heard = 0;
  /** The steps whose records stand and which run again all the same, for a value in memory something needs. */
  private readonly repeated: Set<string>;
  private readonly products = new Set<string>();
  private readonly options: ReuseOptions;

  constructor(options: ReuseOptions) {
    this.options = options;
    const { graph, live, recorded, redone } = options;
    for (const id of graph.walked) for (const target of targetsOf(graph.elements[id])) this.products.add(target);
    this.ledger = new Ledger(graph, live);
    for (const event of recorded) this.ledger.hear(event);
    this.repeated = stepsToRepeat({
      graph, live, ledger: this.ledger,
      stands: (id) => this.stands(id) && !targetsOf(graph.elements[id]).some((target) => this.lost(target)),
      asDrawn: (id) => this.asDrawn(id, redone),
    });
  }

  /** What the record of an element answers for: the element, and the flows a gateway weighs. */
  private weighed(id: string): string[] {
    const { graph } = this.options;
    return [id, ...(GATEWAY_TYPES.has(graph.elements[id].type) ? graph.outgoing.get(id) ?? [] : []).map((flow) => flow.id)];
  }

  private asDrawn(id: string, commit: string | undefined): boolean {
    return !!commit && this.options.drawnAt(commit, id) === this.options.drawn(id);
  }

  private lost(id: string): boolean {
    const uri = this.options.graph.uriOf(id);
    return !!uri && !existsSync(path.join(this.options.dir, uri));
  }

  /** Whether the commit its record names still holds the drawing and the files it ran with; one naming no commit cannot be
   * checked. */
  private stands(id: string): boolean {
    const { graph, prior, repo } = this.options;
    const commit = prior.get(id)?.commit;
    if (!commit || !repo.active) return false;
    const weighed = this.weighed(id);
    const read = weighed.flatMap((part) => this.ledger.reads(part).map((thing) => thing.id));
    const paths = [...new Set([...read, ...targetsOf(graph.elements[id])].flatMap((data) => (data && graph.uriOf(data)) || []))].sort();
    if (paths.length > 0 && repo.changedSince(commit, paths)) return false;
    const properties = (graph.children.get(id) ?? []).filter(({ type }) => type === 'property').map((own) => own.id);
    return [...weighed, ...properties].every((part) => this.asDrawn(part, commit));
  }

  /** Whether an element finds what it found when its record was made, or last trusted: the same makings, and the same values
   * in the state. Of a record no event tells of, nothing says so. */
  private finds(id: string): boolean {
    const { events, prior } = this.options;
    for (; this.heard < events.length; this.heard += 1) this.ledger.hear(events[this.heard]);
    const then = this.ledger.visit(id, prior.get(id)?.when)?.found;
    return !!then && this.weighed(id).every((part) => JSON.stringify(then.get(part)) === JSON.stringify(this.ledger.finds(part)));
  }

  /** What a step wrote into the state along its data edges, by the id each targets: a skip gives it back. */
  private written(id: string): Record<string, unknown> {
    const { graph, prior } = this.options;
    const wrote = this.ledger.visit(id, prior.get(id)?.when)?.wrote;
    return Object.fromEntries(targetsOf(graph.elements[id]).flatMap((target) => {
      const { key } = thingOf(graph, target);
      return wrote?.has(key) ? [[target, wrote.get(key)]] : [];
    }));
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
    const { graph } = this.options;
    return new Map(this.ledger.reads(id).flatMap(({ id: data }): [string, string][] => (
      data && graph.walked.has(data) && !this.products.has(data) && this.lost(data) ? [[data, graph.uriOf(data)!]] : [])));
  }

  // --- what the walk asks ---

  activity(id: string, live: boolean, note: Note): ReturnType<Reuse['activity']> {
    const prior = this.options.prior.get(id);
    if (!prior || live) return { skipped: false };
    const superseded = { skipped: false, superseded: `run ${prior.run}'s record superseded — the step, or what it reads, is not what it was` };
    if (!this.finds(id)) return superseded;
    // Consumers load values themselves (partial runners, per hand-off): existence is enough here.
    try {
      for (const target of targetsOf(this.options.graph.elements[id])) if (this.options.graph.uriOf(target)) this.ensureArtifact(target, id, note);
    } catch (error) {
      if (error instanceof KeptOutOfHistory) throw error; // the history cannot give it back, and a run in its place may differ
      return { skipped: false }; // a failed staging means a real run
    }
    // After the staging, so the comparison reads the artifacts as it and the history have left them.
    if (!this.stands(id)) return superseded;
    if (this.repeated.has(id)) {
      note('activity.repeated', `    run ${prior.run}'s record stands — run again for a value that only memory held`);
      return { skipped: false, trusted: prior.when };
    }
    return { skipped: true, run: prior.run, trusted: prior.when, values: this.written(id) };
  }

  decision(id: string): ReturnType<Reuse['decision']> {
    const prior = this.options.prior.get(id);
    return prior?.what && this.finds(id) && this.stands(id) ? { flow: prior.what, run: prior.run, trusted: prior.when } : undefined;
  }
}
