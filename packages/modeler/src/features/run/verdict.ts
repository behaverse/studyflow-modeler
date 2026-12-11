/**
 * What the browser runner says of the study as it stands, asked of the runner itself (core's `runCheck`): its check
 * page sits in a hidden frame of this page, reads the study as a run would, and answers what it would refuse and what
 * values it waits for. Run reads the answer (`run.ts`), so it opens no tab on a study the runner then turns away. The
 * runner is asked as the study opens and as it changes; one that does not answer leaves Run to open the study unasked.
 */
import type { Issue } from '@core/checks';
import { RUN_CHECK_PAGE, isRunCheckAnswer, isRunCheckReady, type RunCheckAnswer, type RunCheckRequest } from '@core/runCheck';
import { cell, useCell } from '@modeler/app/cell';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** What the runner said of one revision of the study, opened with no value of a link's unless it was asked with some. */
export type Verdict = Pick<RunCheckAnswer, 'unbound' | 'issues'> & { revision: number };

/** The runner's latest answer, which an edit a moment ago may have outrun; none while it has not answered. */
const verdict = cell<Verdict | null>(null);

export const lastVerdict = (): Verdict | null => verdict.get();

export function useVerdict(): Verdict | null {
  return useCell(verdict);
}

/** What stops the runner, of what it said: each error of its checks. None, and the run would reach its first screen
 *  once it has the values it waits for. */
export function refusalsOf(said: Verdict | null): Issue[] {
  return (said?.issues ?? []).filter((issue) => issue.severity === 'error');
}

/** The values the run waits for, of what the runner said: the names the study declares and nothing binds, which the
 *  link that opens it gives. Run's card asks for them. */
export function waitsFor(said: Verdict | null): string[] {
  return said?.unbound ?? [];
}

/** How many reasons Run's tooltip lists before it counts the rest. */
const SHOWN = 3;

/** What stops a run in the runner now, a line each, for the composer's Run: that it cannot, then the first reasons. */
export function useRunStops(): string[] {
  const refused = refusalsOf(useVerdict());
  if (refused.length === 0) return [];
  const rest = refused.length - SHOWN;
  return [
    t('The runner cannot run this study'),
    ...refused.slice(0, SHOWN).map((issue) => issue.message),
    ...(rest > 0 ? [t('and {count} more', { count: rest })] : []),
  ];
}

const sameAs = (issue: Issue) => `${issue.elementId ?? ''}\n${issue.message}`;

/** What Run asks about before it goes on: the plan's `problems`, but one the runner refuses, which is no question,
 *  then what the runner warns of beyond them. */
export function concernsOf(problems: Issue[], said: Verdict | null): Issue[] {
  const refused = new Set(refusalsOf(said).map(sameAs));
  const listed = new Set(problems.map(sameAs));
  const warned = (said?.issues ?? []).filter((issue) => issue.severity === 'warning' && !listed.has(sameAs(issue)));
  return [...problems.filter((problem) => !refused.has(sameAs(problem))), ...warned];
}

/** The values a run is opened with, by name, as its link carries them. */
export type RunValues = Readonly<Record<string, string>>;

/** How an editor's study is asked about, while it is watched. */
const ASKERS = new WeakMap<Editor, (values: RunValues) => Promise<Verdict | null>>();

/**
 * The runner's verdict on the study as it stands, opened with `values`. With none it is the one in hand while the
 * study has not changed since, else asked now; with some it is asked now and kept nowhere. None when the runner cannot
 * be asked or does not answer in time.
 */
export function askRunner(editor: Editor, values: RunValues = {}): Promise<Verdict | null> {
  return ASKERS.get(editor)?.(values) ?? Promise.resolve(null);
}

/** How long a run of changes has to rest before the runner is asked about where it ended: it reads the whole study. */
const SETTLE_MS = 500;
/** How long the check page is given to load, and then to answer. */
const LOAD_MS = 8000;
const ANSWER_MS = 5000;

/** `promise`, given up on after `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('the runner did not answer in time')), ms);
    promise.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

/**
 * Holds the runner's check page in a hidden frame and asks it about the editor's study, as it opens and as it
 * changes; answers what stops that.
 */
export function watchRunner(editor: Editor): () => void {
  const { origin } = window.location;
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = new URL(RUN_CHECK_PAGE, window.location.href).href;
  const loadBy = Date.now() + LOAD_MS;

  let heard = (): void => undefined;
  const listening = new Promise<void>((resolve) => { heard = resolve; });
  const answers = new Map<number, (answer: RunCheckAnswer) => void>();
  let asked = 0;
  /** The question out on the study's latest revision, so one revision is asked about once. */
  let out: { revision: number; answer: Promise<Verdict | null> } | undefined;
  let timer: number | undefined;

  const onMessage = (event: MessageEvent): void => {
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    if (isRunCheckReady(event.data)) heard();
    else if (isRunCheckAnswer(event.data)) answers.get(event.data.id)?.(event.data);
  };

  /** Keeps what was said of `revision`, unless a later one has been answered meanwhile. */
  const keep = (revision: number, said: Verdict | null): void => {
    if (revision >= (verdict.get()?.revision ?? -1)) verdict.set(said);
  };

  /** What the runner says of the study as it stands, opened with `parameters`: thrown when it does not answer. */
  const answer = async (parameters: RunValues): Promise<Pick<RunCheckAnswer, 'unbound' | 'issues'>> => {
    const id = ++asked;
    try {
      const xml = await editor.study.toXml();
      // A page that has not loaded in its time is not waited for again, press after press.
      await within(listening, Math.max(0, loadBy - Date.now()));
      return await within(new Promise<RunCheckAnswer>((resolve) => {
        answers.set(id, resolve);
        frame.contentWindow?.postMessage({ studyflow: 'run-check', id, xml, parameters } satisfies RunCheckRequest, origin);
      }), ANSWER_MS);
    } finally {
      answers.delete(id);
    }
  };

  const ask = async (revision: number): Promise<Verdict | null> => {
    try {
      const { unbound, issues } = await answer({});
      const said: Verdict = { revision, unbound, issues };
      keep(revision, said);
      return said;
    } catch {
      // A study mid-edit that does not serialize, or a runner that does not answer: nothing is known of this revision,
      // and it may be asked about again.
      keep(revision, null);
      if (out?.revision === revision) out = undefined;
      return null;
    }
  };

  /** With the values a run's card gave it: asked now, and kept nowhere, since the next run may give others. */
  const askWith = async (values: RunValues): Promise<Verdict | null> => {
    const { revision } = editor.study;
    try {
      const { unbound, issues } = await answer(values);
      return { revision, unbound, issues };
    } catch {
      return null;
    }
  };

  const fresh = (values: RunValues = {}): Promise<Verdict | null> => {
    if (Object.keys(values).length > 0) return askWith(values);
    const { revision } = editor.study;
    const known = verdict.get();
    if (known?.revision === revision) return Promise.resolve(known);
    if (out?.revision !== revision) out = { revision, answer: ask(revision) };
    return out.answer;
  };

  /** A change after a rest is asked about at once, and a run of changes once more when it ends. */
  const settle = (): void => {
    if (timer === undefined) void fresh();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = undefined;
      void fresh();
    }, SETTLE_MS);
  };

  window.addEventListener('message', onMessage);
  document.body.append(frame);
  ASKERS.set(editor, fresh);
  const unhear = editor.study.on('change', settle);
  void fresh();

  return () => {
    unhear();
    window.clearTimeout(timer);
    window.removeEventListener('message', onMessage);
    frame.remove();
    ASKERS.delete(editor);
    verdict.set(null);
  };
}
