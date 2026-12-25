import type { Host } from '@core/engine';
import { loadAllSchemas } from '@core/notation/loader';
import type { Answers } from '@runner/answers';
import type { Job } from '@runner/jobs';
import { validate, type Nodes } from '@runner/nodes';
import type { AnyNodeDefinition, LogFn, ValidationIssue } from '@runner/nodes/types';
import type { RunObserver } from '@runner/observers';
import { Aborted, Session } from '@runner/session';
import { parseStudyflow, type Studyflow } from '@runner/studyflow';
import { readParticipant, readSubjectId } from '@runner/subject';
import { t } from '@runner/i18n';

/** How long a last screen waits for the answers to be sent before it offers them as a file, in ms. */
const PATIENCE = 10_000;

export type NodeOutcome =
  | { kind: 'complete' }
  | { kind: 'abort'; reason: string };

/** The run's one way out to the screen. */
export type RunView = {
  log: LogFn;
  /** Where the run is: `loading`, `invalid`, `running`, `job:<type>`, `done`, `aborted` or `error`. */
  phase(phase: string): void;
  /** Where the participant's answers are now; `safe` until a step is done. */
  answers(answers: Answers): void;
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

export function named(issue: ValidationIssue): string {
  return issue.nodeId ? `${issue.nodeId}: ${issue.message}` : issue.message;
}

export type Examined = {
  /** Declared and unbound. They come first: the checks would read a study missing them. */
  unbound: string[];
  /** A `warning` among them stops no run. */
  issues: ValidationIssue[];
};

async function examine(studyflow: Studyflow, nodes: readonly AnyNodeDefinition[], log: LogFn): Promise<Examined> {
  const { unbound } = studyflow.parameters;
  return { unbound, issues: unbound.length > 0 ? [] : await validate(studyflow, nodes, log) };
}

/** Whether a run would reach its first screen: what `play` examines first, with no screen or observer. An unreadable
 * study throws. */
export async function check(xml: string, { parameters, loading, machine }: {
  parameters: Record<string, string>;
  loading: Promise<Nodes>;
  machine: Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'>;
}): Promise<Examined> {
  const studyflow = await parseStudyflow(xml, loadAllSchemas(), parameters);
  const { nodes } = await loading;
  // Making the session picks each step's screen, and throws as a run would.
  new Session(studyflow, nodes, machine, { seed: studyflow.seed, variables: studyflow.parameters.values });
  return examine(studyflow, nodes, () => undefined);
}

/** One participant's run, from reading the study to its last screen. `newId` names an anonymous participant, and a run
 * no observer names. */
export async function play(xml: string, { parameters, loading, machine, newId }: {
  parameters: Record<string, string>;
  loading: Promise<Nodes>;
  machine: Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'>;
  newId: () => string;
}, view: RunView): Promise<void> {
  /** Only the observers that record the run are told how it ended. */
  const watching: RunObserver[] = [];
  let session: Session | undefined;
  /** Whether a step was done: a participant who declines consent has given no answers. */
  let answered = false;
  const finish = async (status: 'completed' | 'canceled'): Promise<void> => {
    const over = new AbortController();
    if (answered) void machine.wait(PATIENCE, over.signal, 'end').then(() => view.answers('here'));
    let sent = false;
    for (const observer of watching) sent = await observer.finish({ session: session!, status, log: view.log }) || sent;
    over.abort();
    if (answered) view.answers(sent ? 'safe' : 'here');
  };
  try {
    view.phase('loading');
    const studyflow = await parseStudyflow(xml, loadAllSchemas(), parameters);
    const { nodes, observers } = await loading;
    const { values, overridden, undeclared } = studyflow.parameters;
    const agentId = readSubjectId(parameters) ?? `anon-${newId().slice(0, 8)}`;
    const participant = readParticipant(parameters);
    session = new Session(studyflow, nodes, machine, {
      seed: studyflow.seed,
      participant,
      agentId,
      variables: values,
      onDiagnostic: (message: string) => view.log('error', message),
      // The loop below then goes on to the next job.
      onExpired: () => view.expired(),
    });
    if (participant === undefined && session.draws) {
      view.log('info', 'The link gives no ?participant=, so this session draws at each random gateway as participant 1.');
    }
    view.started(session, studyflow);
    view.log('info', `Read ${studyflow.flowNodes.size} flow nodes.`);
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

    // The first observer to name the run names it.
    let runId: string | undefined;
    for (const observer of observers) {
      const recorded = await observer.start({ studyId: studyflow.studyId, agentId, log: view.log });
      if (!recorded) continue;
      watching.push(observer);
      runId ??= recorded.runId;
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
      } else {
        answered = true;
        view.answers(watching.length > 0 ? 'sending' : 'here');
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
