import type { Host } from '@core/engine';
import { loadAllSchemas } from '@core/notation/loader';
import type { Job } from '@runner/jobs';
import { validate, type Nodes } from '@runner/nodes';
import type { AnyNodeDefinition, LogFn, ValidationIssue } from '@runner/nodes/types';
import type { RunObserver } from '@runner/observers';
import { Aborted, Session } from '@runner/session';
import { Studyflow } from '@runner/studyflow';
import { readParticipant, readSubjectId } from '@runner/subject';
import { t } from '@runner/i18n';

/** How a screen ended: its step done, or refused for a reason. */
export type NodeOutcome =
  | { kind: 'complete' }
  | { kind: 'abort'; reason: string };

/** What the page shows of a run as it goes: the run's one way out to the screen. */
export type RunView = {
  log: LogFn;
  /** Where the run is: `loading`, `invalid`, `running`, `job:<type>`, `done`, `aborted` or `error`. */
  phase(phase: string): void;
  /** The study is read: the session its screens are handed. */
  started(session: Session, studyflow: Studyflow): void;
  /** The study cannot run: what to fix first. */
  refused(issues: ValidationIssue[]): void;
  /** The run could not start, or stopped on an error. */
  failed(message: string): void;
  /** Puts a job's screen up, and resolves with how it ended. */
  show(job: Job): Promise<NodeOutcome>;
  /** The walk ended the screen on show (a timer ran out): it is dropped, and counts as done. */
  expired(): void;
};

/** An issue's text for the screen and the log, prefixed with the step it is about when it has one. */
export function named(issue: ValidationIssue): string {
  return issue.nodeId ? `${issue.nodeId}: ${issue.message}` : issue.message;
}

/** What a study is examined for before a run of it starts. */
export type Examined = {
  /** The names the study declares and nothing binds. They come first: the checks would read a study missing them. */
  unbound: string[];
  /** What the checks found, a `warning` among them, which stops no run. */
  issues: ValidationIssue[];
};

/** The study read with the values it was launched with, examined as a run examines it before its first screen. */
async function examine(studyflow: Studyflow, nodes: readonly AnyNodeDefinition[], log: LogFn): Promise<Examined> {
  const { unbound } = studyflow.parameters;
  return { unbound, issues: unbound.length > 0 ? [] : await validate(studyflow, nodes, log) };
}

/**
 * Whether a run of the study `xml` spells would reach its first screen, launched with `parameters`: what `play` reads
 * and examines before it, with no screen and no observer. A study that cannot be read throws, as it stops a run. The
 * modeler asks this before Run (`check.ts`).
 */
export async function check(xml: string, { parameters, loading, machine }: {
  parameters: Record<string, string>;
  loading: Promise<Nodes>;
  machine: Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'>;
}): Promise<Examined> {
  const studyflow = await Studyflow.parse(xml, loadAllSchemas(), parameters);
  const { nodes } = await loading;
  // The session picks each step's screen as it is made: a study it cannot be made of stops here, as a run does.
  new Session(studyflow, nodes, machine, { seed: studyflow.seed, variables: studyflow.parameters.values });
  return examine(studyflow, nodes, () => undefined);
}

/**
 * One run of the study `xml` spells, for one participant, from reading it to its last screen: read the study with the
 * link's `parameters`, check it, start the plugins that watch the run, walk it one screen at a time, and tell them how
 * it ended. `loading` gives the screens and observers the page has, once its modules are in; `machine` is the clock and
 * chance the walk takes, and `newId` gives a fresh id (an anonymous participant's, a run's no observer names).
 */
export async function play(xml: string, { parameters, loading, machine, newId }: {
  parameters: Record<string, string>;
  loading: Promise<Nodes>;
  machine: Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'>;
  newId: () => string;
}, view: RunView): Promise<void> {
  /** The observers that started, to tell how the run ended and to let go. */
  const watching: RunObserver[] = [];
  let session: Session | undefined;
  const finish = async (status: 'completed' | 'canceled'): Promise<void> => {
    for (const observer of watching) await observer.finish({ session: session!, status, log: view.log });
  };
  try {
    view.phase('loading');
    const studyflow = await Studyflow.parse(xml, loadAllSchemas(), parameters);
    const { nodes, observers } = await loading;
    const { values, overridden, undeclared } = studyflow.parameters;
    // A subject id names the run in the record.
    const agentId = readSubjectId(parameters) ?? `anon-${newId().slice(0, 8)}`;
    const participant = readParticipant(parameters);
    // The session picks each step's screen as it starts, among those the page has.
    session = new Session(studyflow, nodes, machine, {
      seed: studyflow.seed,
      participant,
      agentId,
      variables: values,
      onDiagnostic: (message: string) => view.log('error', message),
      // A screen whose time is up is dropped: the loop below goes on to the next job.
      onExpired: () => view.expired(),
    });
    if (participant === undefined && session.draws) {
      view.log('info', 'The link gives no ?participant=, so this session draws at each random gateway as participant 1.');
    }
    view.started(session, studyflow);
    view.log('info', `Read ${studyflow.flowNodes.size} flow nodes and ${studyflow.sequenceFlows.size} sequence flows.`);
    for (const name of overridden) {
      view.log('info', `The link sets '${name}' to ${parameters[name]}, replacing the study's own value.`);
    }
    for (const name of undeclared) {
      view.log('skip', `'${name}' is not a declared parameter of this study; its value is bound anyway.`);
    }

    // A value the link leaves unset is the first thing to fix, before the checks read a study missing it.
    const { unbound, issues: found } = await examine(studyflow, nodes, view.log);
    const issues: ValidationIssue[] = unbound.length > 0
      ? [{ message: t('This study expects {names} to be set, and this link does not set them. Add them to the address, e.g. &{first}=...', { count: unbound.length, names: unbound.join(', '), first: unbound[0] }) }]
      : found;
    for (const issue of issues) view.log(issue.severity === 'warning' ? 'skip' : 'error', named(issue));
    const blocking = issues.filter((issue) => issue.severity !== 'warning');
    if (blocking.length > 0) {
      view.refused(blocking);
      view.phase('invalid');
      return;
    }

    // The plugins watching the run start with it; the first to name the run names it.
    let runId: string | undefined;
    for (const observer of observers) {
      const started = await observer.start({ studyId: studyflow.studyId, agentId, log: view.log });
      watching.push(observer);
      runId ??= started?.runId;
    }
    session.sessionId = runId ?? newId();

    view.phase('running');
    for await (const job of session.traverse()) {
      view.phase(`job:${job.type}`);
      const outcome = await view.show(job);
      // A step refused leaves by its error boundary event when it carries one; else the run stops there.
      if (outcome.kind === 'abort') {
        view.log('error', `'${job.node.id}' was not finished: ${outcome.reason}.`);
        session.abort(outcome.reason);
      }
    }
    view.phase('done');
    await finish('completed');
  } catch (err) {
    if (err instanceof Aborted) {
      view.log('error', `The run stopped: ${err.message}.`);
      view.phase('aborted');
      await finish('canceled');
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    view.log('error', message);
    view.failed(message);
    view.phase('error');
    if (session) await finish('canceled');
  } finally {
    for (const observer of watching) await observer.close?.();
  }
}
