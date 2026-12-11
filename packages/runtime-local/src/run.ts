/**
 * The local runtime: it hosts the walk (packages/core/src/engine) on this machine. It never executes an element
 * itself: each plugin's `runtimes.local` command is started once, asked for its claims and then handed one element at
 * a time (CONTRACT.md, beside this folder, is that contract). A run leaves a run directory, `--repo DIR` or else
 * `~/.studyflow/runs/<id>/` (YYMMDD plus a codename, `260821heron/`), or the one the study handed to it already
 * lives in: the artifacts the `uri`s name, a copy of the study stamped `executed` (of a `.studyflow.yaml`, the file's
 * own text with the run's state and records added), `studyflow.log` and the journal,
 * all in a git repository whose commit bodies hold the step records (packages/runtime-local/src/prov.ts); with
 * `--data-outside-history`, its commits hold the study and the SHA-256 of the rest, which stays in the directory alone.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CONTAINER_TYPES, Graph, Walk, concealedSeeds, modelIndexOf, planElement, planOf, recordOf, stateOf, type Entry, type Handback, type Host, type ModelIndex, type Note, type Plan, type RunEvent } from '@core/engine';
import { revealedSeed } from '@core/checks/concealed';
import { isElement, type Element, type StudyModel } from '@core/model/index';
import { VirtualClock } from '@runtime-local/clock';
import { RunLog, timelineTimestamp } from '@runtime-local/log';
import { Records, humanBytes, type ReuseOptions } from '@runtime-local/reuse';
import { PartialRunner, discoverRunners, type RunnerCommand } from '@runtime-local/runners';
import { RunRepo, TIMELINE_FIELDS, authorOf, branchPoint, elementRecords, invalidatedElements, signature, stampElement, type ElementRecord, type Stamp } from '@runtime-local/prov';

export type LocalRun = {
  /** The study file as given. */
  input: string;
  model: StudyModel;
  /** Writes the study to `target`, in the format the original is spelled in; `warn` hears what of the original it
   * could not keep. */
  write(model: StudyModel, target: string, warn: (message: string) => void): Promise<void>;
  /** Reads a study back from the bytes a commit holds under the archive's name; undefined when it will not read. */
  read(bytes: Uint8Array): Promise<StudyModel | undefined>;
  /** The folders that hold plugins, in the order a name is looked for: the shipped ones (the checkout's `plugins/`, or
   * `libexec/plugins` as installed), those installed with `studyflow plugin add`, then each `STUDYFLOW_PLUGINS` directory. */
  pluginRoots: string[];
  /** The runner SDK's folder (`runner.py`, `feel.py`), which each runner is given on its `PYTHONPATH`. */
  sdk?: string;
  /** The protocol's digest (core's `protocolDigest`), recorded as the run's `plan`. */
  digest: string;
  /** The tool name the run record gives for what ran it. */
  tool: string;
  /** Who ran it, `Name <email>` or a name alone: its commits and its record name them. Without one they name no one. */
  author?: string;
  /** The run repository to write into, its name being the run id. */
  repo?: string;
  /** Keep the run's data out of the repository's history: its commits hold the study and `data.sha256`, the SHA-256 of
   * every other file in the run directory. Asked at a repository's first commit, every later run in it keeps it. */
  dataOutsideHistory?: boolean;
  /** More directories to stage boundary inputs from, after the study's own and before the working directory. */
  inputs?: string[];
  /** Re-run from this point in the repository's history (a commit-ish), branching there. */
  from?: string;
  /** Ignore the study's per-element run records and re-run every step. */
  fresh?: boolean;
  /** How many instances of a pool of several walk at once; one after another by default. */
  concurrency?: number;
  quiet?: boolean;
  /** `NAME=COMMAND`: override a discovered partial runner, or add one. */
  runners?: string[];
  /** Keep the `.cache` folder with the run's values after each element, and write the debug lines to the log. */
  debug?: boolean;
  /** `NAME[=VALUE]` options for the runners, in plan.json `options`. */
  options?: string[];
  /** `GATEWAY=SEED`, or `GATEWAY=@FILE` to read it from a file: the seed of a random gateway that conceals its
   * allocation (`seedDigest`), which the file does not hold. */
  allocationSeeds?: string[];
  /** Seconds a hand-off may take before it is stopped, and its step fails. */
  stepTimeout?: number;
  /** Seconds a runner has to answer `initialize` before the run stops (600 by default). */
  startTimeout?: number;
  /** The clock the study's timers wait on: the machine's (`real`, the default), or a `virtual` one that jumps ahead to
   * the next timer whenever the walk is idle (src/clock.ts). */
  clock?: 'real' | 'virtual';

  /* What the run takes from the process that hosts it, which that process's entry reads once (the CLI's `cli.ts`). */

  /** The environment: its PATH and `STUDYFLOW_<NAME>_PY` name runners, each runner's process starts with it, and git
   * runs in it. */
  env: NodeJS.ProcessEnv;
  /** The working directory: what a relative path is read against, and the last place a boundary input is staged from. */
  cwd: string;
  /** The process's id, which each runner is told (`STUDYFLOW_RUN_PID`), so what it leaves running can follow the walk. */
  pid: number;
  /** Where a run with no repository of its own gets one: a folder in it, named by the run's id (`~/.studyflow/runs`). */
  runs: string;
  /** The clock, the stopwatch, the timers and the chance the walk takes: the machine's (core's `MACHINE`), which a
   * virtual clock runs ahead of. */
  machine: Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'>;
  /** Has `stop` called when the person running the study interrupts it (Ctrl-C), and returns how to stop listening. */
  interrupted(stop: () => void): () => void;
  /** Asks the person at the terminal one question; left out when there is no terminal to ask at. */
  ask?(question: string): Promise<string>;
};

/** Short words for a run id's codename tail, drawn from the run's exact start moment. */
const ANIMALS = [
  'cat', 'dog', 'bee', 'crab', 'deer', 'dove', 'elk', 'finch', 'fox', 'ibis', 'lark', 'lynx', 'mole', 'moth', 'otter', 'owl', 'seal', 'sparrow',
  'swan', 'trout', 'shark', 'tiger', 'toad', 'tuna', 'viper', 'whale', 'wolf', 'zebra', 'jellyfish', 'kangaroo', 'lemur', 'monkey', 'octopus',
];

/** Sortable, human-trackable id: YYMMDD plus a codename the start moment draws (260821otter). */
function runStamp(moment: Date): string {
  return `${moment.toISOString().slice(2, 10).replaceAll('-', '')}${ANIMALS[moment.getTime() % ANIMALS.length]}`;
}

/** An explicit `--repo`, else the study's own directory when it is a run repository, else a fresh one in `runs`. A
 * relative path is read against `cwd`. */
function resolveRepoDir(explicit: string | undefined, input: string, started: Date, { cwd, runs }: Pick<LocalRun, 'cwd' | 'runs'>): string {
  if (explicit !== undefined) {
    // `studyflow.log` is what marks a directory as ours; without it a run would sweep a stranger's files.
    const occupied = existsSync(explicit) && (!statSync(explicit).isDirectory() || readdirSync(explicit).length > 0);
    if (occupied && !existsSync(path.join(explicit, 'studyflow.log'))) {
      throw new Error(`${explicit} is not a studyflow run repository (no studyflow.log in it). `
        + 'Point --repo at an earlier run\'s directory, or at a new one.');
    }
    return path.resolve(cwd, explicit);
  }
  if (existsSync(path.join(path.dirname(input), 'studyflow.log'))) return path.resolve(cwd, path.dirname(input));
  const stamp = runStamp(started);
  let candidate = path.join(runs, stamp);
  for (let attempt = 2; existsSync(candidate); attempt += 1) candidate = path.join(runs, `${stamp}${attempt}`);
  return candidate;
}

/** The run state a study carries, as a tree of its own. */
const stateIn = (model: StudyModel): Record<string, any> => structuredClone(model.study.state ?? {});

/** Puts `tree` on the study as its run state; an empty one leaves it none. */
function setState(model: StudyModel, tree: Record<string, unknown>): void {
  if (Object.keys(tree).length > 0) model.study.state = structuredClone(tree);
  else delete model.study.state;
}

export async function runLocal(run: LocalRun): Promise<number> {
  // Every runner it starts is told when the run is over, however it ends.
  const started: PartialRunner[] = [];
  try {
    return await hostRun(run, started);
  } finally {
    await Promise.all(started.map((runner) => runner.shutdown()));
  }
}

/** One run, from its repository to its last commit: each step below is a function of what it is handed. */
async function hostRun(run: LocalRun, runners: PartialRunner[]): Promise<number> {
  const { model } = run;
  const opened = openRunRepo(run);
  const { dir, runId, log, repo, startedAt, started, stamp, who, archive } = opened;
  const { index, elements, sources, plan, concealed, commands } = await planRun(run);
  // Root seed: read from the study, never drawn here. Partial runners read the same plan, so every process seeds
  // identically. A study without a seed runs unseeded.
  const { seed } = plan.study;
  const { prior, branched } = branchForRerun(run, opened, elements);
  const { state, redone } = await startingState(run, opened);
  const { timeline, respelled } = await archiveStamped(run, opened, seed, state);
  const { claimed, cache } = await claimElements(run, opened, plan, commands, runners);
  const drawnAt = await drawingsAt(run, opened, prior);

  // Under `--clock virtual` the timers wait on a clock that jumps ahead whenever the walk is idle, and what the run
  // records is timed by it: when each step began, how long a rest lasted, when each event happened.
  const virtual = run.clock === 'virtual';
  const clock = virtual ? new VirtualClock(run.machine.clock, (at, by) => log.event('clock.advanced', `  the virtual clock moves ${humanSpan(by)} ahead, to ${timelineTimestamp(new Date(clock!.now()))}, for ${at}`, { level: 'debug' })) : undefined;
  const machine: LocalRun['machine'] = clock
    ? { ...run.machine, clock: () => clock.now(), stopwatch: () => clock.now(), wait: (ms, signal, at) => clock.wait(ms, signal, at) }
    : run.machine;
  const stamped = (): string => timelineTimestamp(new Date(machine.clock()));

  const graph = new Graph(plan);
  const { events, keep } = recordKeeper(opened, plan, prior);
  // What a re-run may reuse is judged against the run directory as `restoreAppended` leaves it, which needs to know
  // what never skips, which the walk says, which needs its host. So the host is told where to ask for the records
  // (and, under --debug, for the walk), and both are made below, before the walk runs and first asks.
  const host = localHost({
    machine, clock, claimed, graph, dir, log, keep, stamped,
    records: () => records,
    // --debug: every element leaves `<id>.state.json` in `.cache/`, read off the walk as it leaves the element.
    passed: run.debug ? (id) => writeState(walk, cache, id) : undefined,
  });
  const walk: Walk = new Walk(plan, host, { seed, state, concealed, concurrency: run.concurrency });
  restoreAppended(opened, plan, graph, walk.live, redone);
  const records = new Records({ graph, prior, repo, dir, sources, drawnAt, drawn: (id) => drawn(model, index.walked.get(id)!.element) });

  // The trailers of a commit that stamps no element are the document stamp's own attributes.
  const trailers = { 'Prov-Action': 'executed', 'Prov-When': startedAt, 'Prov-Who': who, 'Prov-With': run.tool, 'Prov-Run': runId, 'Prov-Seed': seed, ...(virtual ? { 'Prov-Clock': 'virtual' } : {}) };
  const studyId = index.root.id ?? '';
  keep({ event: 'started', at: startedAt, run: runId, state: structuredClone(state), stamp: timeline });
  repo.commit(`started ${studyId} (${stamp})`, trailers, startedAt);
  const begun = repo.head();
  log.event('run.started', plan.study.name ?? studyId);
  log.event('run.started', `  [${studyId}]  plan ${run.digest}  rootSeed ${seed}  repo ${dir}`, { level: 'debug' });
  if (virtual) log.event('clock.virtual', '  the timers run on a virtual clock: it jumps ahead to the next one whenever the walk is idle');

  const stop = (): void => walk.abort(new Error('stopped by the person running it'));
  const heard = run.interrupted(stop);
  try {
    await walk.run();
  } catch (error) {
    log.event('run.failed', `  ${(error as Error)?.name ?? 'Error'}: ${(error as Error)?.message ?? error}`, { level: 'error' }, (error as Error)?.stack);
    walk.steps.status = 'error';
  } finally {
    heard();
    clock?.stop();
  }
  // The runners end before the cache they were given goes.
  await Promise.all(runners.map((runner) => runner.shutdown()));

  stampRecords(model, events, { plan, walked: index.walked, runId, branched, concealed, commits: repo.executedSince(begun), head: repo.head() });
  await run.write(model, archive, respelled);
  log.event('diagram.archived', `  → ${archive}`, { level: 'debug' });

  if (!run.debug) rmSync(cache, { recursive: true, force: true });
  const { status } = walk.steps;
  log.event('run.finished', `  → ${dir}/ (${status}) in ${(run.machine.clock() - started.getTime()).toFixed(1)}ms`, { level: status === 'ok' ? 'info' : 'error' });
  const ended = stamped();
  keep({ event: 'finished', at: ended, status });
  repo.commit(`finished ${studyId} (${status})`, trailers, ended);
  repo.tidy();
  return status === 'ok' ? 0 : 1;
}

/** The run's repository, and where its account goes. */
type Opened = {
  /** When the run started, by the machine's clock: as a date, and as the timeline writes it. */
  started: Date;
  startedAt: string;
  /** The run's sortable name: its branch's, and a fresh repository's. */
  stamp: string;
  /** The run directory, whose name is the run id. */
  dir: string;
  runId: string;
  log: RunLog;
  repo: RunRepo;
  /** The study as run, in the run directory under its own name. */
  archive: string;
  /** Who runs it, as a record names them. */
  who: ReturnType<typeof signature> | undefined;
};

/** Opens the run's repository, or makes it, and starts its log. What changed in the directory outside a run is
 * committed first, as its own. */
function openRunRepo(run: LocalRun): Opened {
  const author = run.author === undefined ? undefined : authorOf(run.author);
  const started = new Date(run.machine.clock());
  const stamp = runStamp(started);
  const dir = resolveRepoDir(run.repo, run.input, started, run);
  const log = new RunLog(run.quiet ?? false, run.debug ?? false, run.machine.clock);
  log.start(dir);
  const repo = new RunRepo(dir, log.event, run.env, author);
  // A run interrupted mid-commit leaves git's lock behind; nothing else commits into a run repository.
  rmSync(path.join(dir, '.git', 'index.lock'), { force: true });
  repo.open();
  // The study as run, under its own name: with the data kept out of the history, the one file the history holds.
  const archive = path.join(dir, path.basename(run.input));
  repo.keepDataOut(path.basename(archive), run.dataOutsideHistory ?? false);
  const startedAt = timelineTimestamp(started);
  // A repository created just now has nothing to attribute to anyone: its baseline is the `started` commit.
  if (!repo.created && repo.dirty()) repo.commit('changed outside a run', { 'Prov-Action': 'modified', 'Prov-When': startedAt }, startedAt);
  return { started, startedAt, stamp, dir, runId: path.basename(dir), log, repo, archive, who: author && signature(author) };
}

/** What the run walks: the study's plan, its elements, where its boundary inputs may be staged from, the seed of each
 * gateway that conceals its allocation, and the runners in reach, by name. */
async function planRun(run: LocalRun): Promise<{ index: ModelIndex; elements: Element[]; sources: string[]; plan: Plan; concealed: Record<string, string>; commands: Map<string, RunnerCommand> }> {
  const index = modelIndexOf(run.model);
  const elements = [...index.walked.values()].map(({ element }) => element);
  const sources = [...new Set([path.resolve(run.cwd, path.dirname(run.input)), ...(run.inputs ?? []).map((input) => path.resolve(run.cwd, input)), run.cwd])];
  const options = Object.fromEntries((run.options ?? []).map((option) => {
    const at = option.indexOf('=');
    return at < 0 ? [option, true] : [option.slice(0, at), option.slice(at + 1)];
  }));
  const plan = planOf(run.model, { options, sources });
  // A gateway that conceals its allocation draws from a seed the file shows only as its digest: the one given for it
  // here, else the one an earlier run revealed on it. Each is held against the digest before anything runs.
  const given: Record<string, string> = {};
  for (const element of elements) {
    const revealed = element.id && plan.elements[element.id]?.extensions[0]?.attributes.seedDigest ? revealedSeed(element) : undefined;
    if (revealed) given[element.id!] = revealed;
  }
  for (const spec of run.allocationSeeds ?? []) {
    const at = spec.indexOf('=');
    if (at < 1 || at === spec.length - 1) throw new Error(`--allocation-seed wants GATEWAY=SEED or GATEWAY=@FILE, got '${spec.slice(0, at + 1)}…'`);
    const value = spec.slice(at + 1);
    given[spec.slice(0, at)] = value.startsWith('@') ? readFileSync(value.slice(1), 'utf8').trim() : value;
  }
  const concealed = await concealedSeeds(plan, given);

  // The runners, once the study is read: its `dependencies` go into every script runner's environment.
  const commands = discoverRunners(run.pluginRoots, plan.study.dependencies, run.env);
  for (const spec of run.runners ?? []) {
    const at = spec.indexOf('=');
    if (at < 1 || at === spec.length - 1) throw new Error(`--runner wants NAME=COMMAND, got '${spec}'`);
    commands.set(spec.slice(0, at), { command: spec.slice(at + 1) });
  }
  return { index, elements, sources, plan, concealed, commands };
}

/** The records the study carries, and the branch a re-run from an earlier point takes: a run given `--from`, or whose
 * study invalidates a step, branches at that step's commit and keeps the records of what was made before it. */
function branchForRerun(run: LocalRun, { repo, log, dir, stamp }: Opened, elements: Element[]): { prior: Map<string, ElementRecord>; branched: boolean } {
  // The records the study carries, read before this run stamps its own. The input file is never touched; the stamp
  // lands on the archived copy.
  const prior = run.fresh ? new Map<string, ElementRecord>() : elementRecords(elements);
  const invalidated = invalidatedElements(elements);

  // Branching has first claim on the run's branch name; a detached HEAD only attaches without one.
  let branched = false;
  if (repo.active && (run.from || invalidated.length > 0)) {
    const point = branchPoint(repo, invalidated, run.from);
    // Branches are the only refs; runs live as `started`/`finished` boundary commits.
    const branch = `run/${stamp}`;
    if (point && repo.branch(branch, `${point}^`)) {
      branched = true;
      // The checkout replaced the file the log had open; this run's log starts here.
      log.start(dir);
      log.event('git.branched', `  ${branch} at the parent of ${point} — re-running from there`);
    } else if (!point) {
      log.event('git.branchpoint.missing', `  ${run.from || invalidated.join(', ')} has no commit this history can branch at — re-running in place instead of branching`, { level: 'warning' });
    }
  }
  if (repo.active && !branched && !repo.currentBranch() && repo.branch(`run/${stamp}`)) {
    // A commit checked out by hand: this run gets a branch, not commits nothing points at.
    log.event('git.branched', `  run/${stamp} at the detached HEAD this run started from`);
  }
  if (!branched) return { prior, branched };
  // The checkout took out of the worktree what was made after the branch point, files or not: the records of that
  // work go with it, so those steps re-run.
  const history = repo.executed();
  return { prior: new Map([...prior].filter(([id, record]) => history.has(`${id} ${record.when}`))), branched };
}

/**
 * The state the run starts from, and the `started` commit of the run it redoes, if any. A run in a history redoes the
 * run before it: it walks the study from its start again, reusing what still stands. So it starts from the state that
 * run started from, as the study archived at that run's start holds it, and what it walks again counts, and draws, as
 * it did then. The runs' own records, on the study's root, are history, and keep growing.
 */
async function startingState(run: LocalRun, { repo, archive, log }: Opened): Promise<{ state: Record<string, any>; redone: string | undefined }> {
  const redone = repo.lastStarted();
  const then = redone ? repo.fileAt(redone, path.basename(archive)) : undefined;
  const earlier = then && await run.read(then).catch(() => undefined);
  if (!earlier) return { state: stateIn(run.model), redone };
  log.event('state.restored', `  from ${redone!.slice(0, 8)}, where the run this one redoes started`, { level: 'debug' });
  return { state: stateIn(earlier), redone };
}

/** Stamps the study with this run, gives it the state the run starts from, and archives it before the first step, so a
 * killed run still leaves a readable study behind. Returns the stamp as the record keeps it, and what hears that an
 * archive could not keep the file's own text. */
async function archiveStamped(run: LocalRun, { startedAt, who, runId, dir, archive, log }: Opened, seed: Plan['study']['seed'], state: Record<string, any>) {
  const numeric = seed !== null && seed.trim() !== '' && Number.isFinite(Number(seed));
  const document: Stamp = { action: 'executed', when: startedAt, who, with: run.tool, run: runId, seed: numeric ? Number(seed) : seed ?? undefined, plan: run.digest, clock: run.clock === 'virtual' ? 'virtual' : undefined };
  const timeline = Object.fromEntries(TIMELINE_FIELDS.flatMap((name) => (document[name] ? [[name, document[name]]] : [])));
  const root = run.model.primaryRoot();
  if (root) stampElement(root, timeline);
  setState(run.model, state);

  mkdirSync(dir, { recursive: true });
  const respelled = (message: string): void => log.event('diagram.respelled', `  ${message}`, { level: 'warning' });
  await run.write(run.model, archive, respelled);
  log.event('diagram.archived', `  → ${archive}`, { level: 'debug' });
  return { timeline, respelled };
}

/** The runner that runs each claimed element, and whether its claim is live. */
type Claimed = Map<string, { runner: PartialRunner; live: boolean }>;

/** Starts the runners and settles which elements each runs. Partial runners never open the study: they read
 * `.cache/plan.json`. Each is started once (and kept in `runners`, to be told when the run is over) and asked which ids
 * it will run; one with nothing to run in this study is not kept waiting for it. */
async function claimElements(run: LocalRun, { dir, log }: Opened, plan: Plan, commands: Map<string, RunnerCommand>, runners: PartialRunner[]): Promise<{ claimed: Claimed; cache: string }> {
  const cache = path.join(dir, '.cache');
  const claimed: Claimed = new Map();
  if (commands.size > 0) {
    mkdirSync(cache, { recursive: true });
    writeFileSync(path.join(cache, 'plan.json'), JSON.stringify(plan, null, 1));
  }
  for (const [name, command] of commands) runners.push(new PartialRunner(name, command, dir, log, { timeout: run.stepTimeout, startTimeout: run.startTimeout, local: run.sdk, env: run.env, pid: run.pid, ask: run.ask }));
  // Every runner is asked at once; a claim is settled in the order the runners were found.
  const answers = await Promise.all(runners.map(async (runner) => ({ runner, answer: await runner.claims() })));
  for (const { runner, answer } of answers) {
    if (!answer) {
      log.event('runner.unavailable', `  the ${runner.name} runner needs ${runner.argv[0]}, which is not on this machine: it claims nothing`, { level: 'warning' });
      continue;
    }
    const { elements: ids, live } = answer;
    for (const id of ids) {
      const other = claimed.get(id)?.runner;
      if (other && other !== runner) {
        throw new Error(`${id} is claimed by both the ${other.name} and ${runner.name} runners — one element, one runner (drop one, or scope their claims apart)`);
      }
      claimed.set(id, { runner, live });
    }
  }
  const taking = new Set([...claimed.values()].map(({ runner }) => runner));
  await Promise.all(runners.filter((runner) => !taking.has(runner)).map((runner) => runner.shutdown()));
  return { claimed, cache };
}

/** One element as a study draws it: what a re-run compares to tell a step that changed. */
const drawn = (of: StudyModel, element: Element): string => JSON.stringify(planElement(of, element));

/** How the study each standing record's commit holds drew each element, read once per commit: undefined for a commit
 * with no readable study, null for an element that study lacks. */
async function drawingsAt(run: LocalRun, { repo, archive }: Opened, prior: Map<string, ElementRecord>): Promise<ReuseOptions['drawnAt']> {
  const studies = new Map<string, Map<string, string>>();
  for (const commit of new Set([...prior.values()].flatMap((record) => record.commit ?? []))) {
    const bytes = repo.fileAt(commit, path.basename(archive));
    const then = bytes && await run.read(bytes).catch(() => undefined);
    if (then) studies.set(commit, new Map([...modelIndexOf(then).walked].map(([id, { element }]) => [id, drawn(then, element)])));
  }
  return (commit, id) => {
    const study = studies.get(commit);
    return study === undefined ? undefined : study.get(id) ?? null;
  };
}

/**
 * The run's record (packages/core/src/engine/record.ts): `keep` appends each event to `events` and to `events.jsonl`
 * as it happens. A step that settles is a checkpoint: what it wrote in the run directory, committed under trailers
 * that restate it; the record is committed with the run's `started` and `finished` commits.
 */
function recordKeeper({ log, repo, runId }: Opened, plan: Plan, prior: Map<string, ElementRecord>): { events: RunEvent[]; keep(event: RunEvent): void } {
  const events: RunEvent[] = [];
  const keep = (event: RunEvent): void => {
    if (event.event === 'reused') event.trusted = prior.get(event.id)?.when ?? '';
    events.push(event);
    log.record(event);
    const settles = event.event === 'executed' || event.event === 'failed' || event.event === 'reused';
    if (!settles || (plan.elements[event.id]?.type ?? '').endsWith('Event')) return;
    const { id, at } = event;
    const flow = 'flow' in event ? event.flow : undefined;
    const node = { 'Prov-Run': runId, 'Prov-When': at, 'Prov-Node': id };
    if (event.event === 'failed') repo.checkpoint(`failed ${id}`, node, at);
    else if (event.event === 'reused') repo.checkpoint(`skipped ${id} (${flow ? `${flow}, ` : ''}run ${event.run})`, node, at);
    else repo.checkpoint(flow ? `executed ${id}: ${flow}` : `executed ${id}`, { ...node, 'Prov-Action': 'executed', ...(flow ? { 'Prov-What': flow } : {}) }, at);
  };
  return { events, keep };
}

/** The walk's host on this machine: a claimed element goes to its runner, each event to the record, and what a step
 * was given or made in the run directory is noted. `records` is asked once the walk runs. */
function localHost({ machine, clock, claimed, graph, records, dir, log, keep, stamped, passed }: {
  machine: LocalRun['machine'];
  /** The virtual clock, when the run is on one: it does not jump while a hand-off is in progress. */
  clock: VirtualClock | undefined;
  claimed: Claimed;
  graph: Graph;
  records: () => Records;
  dir: string;
  log: RunLog;
  keep: (event: RunEvent) => void;
  /** A timestamp for a record, by the run's clock. */
  stamped: () => string;
  passed: Host['passed'];
}): Host {
  return {
    ...machine,
    claim: (id) => { const claim = claimed.get(id); return claim && { name: claim.runner.name, live: claim.live }; },
    perform: async (id, values, { attributes, message, conversation, asker, talk, note, signal }) => {
      // A runner stages the boundary inputs it reads: one the repository lacks before the hand-off and holds after it
      // was imported by this run.
      const absent = graph.walked.has(id) ? records().absentInputs(id) : new Map<string, string>();
      const hand = (): Promise<Handback> => claimed.get(id)!.runner.element(id, values, { attributes, message, conversation, asker, talk, signal });
      const handed = clock ? await clock.during(hand) : await hand();
      for (const [data, uri] of absent) {
        if (!existsSync(path.join(dir, uri))) continue;
        keep({ event: 'imported', id: data, uri, at: stamped() });
        note('artifact.staged', `    ▤ stage ${uri}  ${humanBytes(statSync(path.join(dir, uri)).size)}`);
      }
      return handed;
    },
    log: log.event,
    now: stamped,
    get reuse() { return records(); },
    record: keep,
    outputs: (_id, targets, _entry, note: Note) => {
      for (const target of targets) {
        const uri = graph.uriOf(target);
        if (!uri || !existsSync(path.join(dir, uri))) continue;
        keep({ event: 'created', id: target, uri, at: stamped() });
        note('artifact.saved', `    ▤ save ${uri}  ${humanBytes(statSync(path.join(dir, uri)).size)}`);
      }
    },
    passed,
  };
}

/** `--debug`: what the walk leaves in `.cache/<id>.state.json` as it leaves an element: the run's values once it is
 * done, with its `result` and `durationMs` beside them. */
function writeState(walk: Walk, cache: string, id: string): void {
  const values = walk.jsonValues();
  const entry: Entry | undefined = walk.steps.entries.findLast((candidate) => candidate.node === id);
  if (entry) {
    const generated = (entry.generated as string[] | undefined) ?? [];
    const result = walk.values.has(id) ? walk.values.get(id)
      : generated.length > 0 ? walk.values.get(generated[0]) : (entry.taken as { sequenceFlow?: string } | undefined)?.sequenceFlow;
    if (result !== undefined) values.result = result;
    if (entry.durationMs !== undefined) values.durationMs = entry.durationMs;
  }
  mkdirSync(cache, { recursive: true });
  writeFileSync(path.join(cache, `${id}.state.json`), JSON.stringify(values));
}

/** A data store a step that never skips (`live`) writes (a trial log each subject appends to) starts as it was when the
 * run this one redoes started (`redone`, its `started` commit), or goes when it did not exist then: what the redone
 * steps appended, they append again. */
function restoreAppended({ repo, dir, log }: Opened, plan: Plan, graph: Graph, live: Set<string>, redone: string | undefined): void {
  if (!redone) return;
  const appended = new Set([...live].flatMap((id) => (plan.elements[id]?.outputs ?? [])
    .flatMap(({ target }) => (target && plan.elements[target]?.type === 'dataStoreReference' ? graph.uriOf(target) ?? [] : []))));
  for (const uri of appended) {
    if (!repo.restore(uri, redone)) rmSync(path.join(dir, uri), { force: true });
    log.event('artifact.restored', `  ▤ ${uri}, as it was when the run this one redoes started`, { level: 'debug' });
  }
}

/**
 * The study's account of the run, read off its record: the state it leaves, and a record on each element. `commits`
 * holds the commit that last executed each element in this run, `head` where the run had reached by its end.
 */
function stampRecords(model: StudyModel, events: RunEvent[], { plan, walked, runId, branched, concealed, commits, head }: {
  plan: Plan;
  walked: ModelIndex['walked'];
  runId: string;
  branched: boolean;
  concealed: Record<string, string>;
  commits: Map<string, string>;
  head: string;
}): void {
  // Skipped steps keep the record of the run that did the work. A branching run supersedes work records instead of
  // replacing them (the first branch's stay, so the trail shows both branches), and start and end events supersede
  // too, so a replay walks every run end to end. Only containers always replace in place, and `reused` lines: the
  // trail carries each element's latest reuse only.
  const replaces = (action: string, id: string): string | undefined =>
    (!branched || action === 'reused' || CONTAINER_TYPES.has(plan.elements[id]?.type) ? action : undefined);
  // The commit a step's record points at: what it ran with, and what it made, as git holds them. An event leaves no
  // commit of its own: its record points at where the run had reached by the end.
  const commitOf = (id: string): string | undefined => commits.get(id) || head;
  const { executed, decided, created, imported, reused } = recordOf(events);
  const stamps: [id: string, action: string, extra: Stamp][] = [
    ...[...executed.keys()].sort().map((id): [string, string, Stamp] => [id, 'executed', { commit: commitOf(id) }]),
    // A gateway that conceals its allocation reveals its seed here, once its run has drawn, so anyone can redo its draws.
    ...[...decided].sort().map(([id, { flow }]): [string, string, Stamp] => [id, 'executed', { what: flow, allocationSeed: concealed[id], commit: commits.get(id) }]),
    ...[...created.keys()].sort().map((id): [string, string, Stamp] => [id, 'created', {}]),
    ...[...imported.keys()].sort().map((id): [string, string, Stamp] => [id, 'imported', {}]),
    ...[...reused].sort().map(([id, { trusted }]): [string, string, Stamp] => [id, 'reused', { what: trusted }]),
  ];
  const moments = new Map<string, string>([
    ...imported, ...executed, ...created,
    ...[...decided].map(([id, { when }]): [string, string] => [id, when]),
    ...[...reused].map(([id, { when }]): [string, string] => [id, when]),
  ]);
  setState(model, stateOf(events));
  for (const [id, action, extra] of stamps) {
    const element = walked.get(id)?.element;
    if (element) stampElement(element, { action, when: moments.get(id), run: runId, ...extra }, replaces(action, id));
  }
  // A step's data edges say what it read and what it wrote, `what` the commit holding that data as it read and wrote
  // it, the one its own record points at.
  for (const id of [...executed.keys()].sort()) {
    const step = walked.get(id)?.element;
    for (const [edges, action] of [[step?.dataInputAssociations, 'read'], [step?.dataOutputAssociations, 'wrote']] as const) {
      for (const edge of Array.isArray(edges) ? edges : []) {
        if (isElement(edge) && edge.id) stampElement(edge, { action, when: moments.get(id), run: runId, what: commitOf(id) }, replaces(action, id));
      }
    }
  }
}

/** A span of time as a person reads it: `21d`, `3h 20m`, `45s`. */
function humanSpan(ms: number): string {
  const units: [string, number][] = [['d', 86_400_000], ['h', 3_600_000], ['m', 60_000], ['s', 1000]];
  const parts: string[] = [];
  let left = Math.round(ms);
  for (const [unit, size] of units) {
    const count = Math.floor(left / size);
    if (count > 0 && parts.length < 2) parts.push(`${count}${unit}`);
    left -= count * size;
  }
  return parts.join(' ') || `${Math.round(ms)}ms`;
}
