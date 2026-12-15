/** The runner's check page in a hidden frame judges the study as it changes; one that does not answer stops no run. */
import type { Issue } from '@core/checks';
import { RUN_CHECK_PAGE, isRunCheckAnswer, isRunCheckReady, type RunCheckAnswer, type RunCheckRequest } from '@core/runCheck';
import { cell, useCell } from '@modeler/app/cell';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** The runner's answer on one revision, opened with no link values unless asked with some. */
export type Verdict = Pick<RunCheckAnswer, 'unbound' | 'issues'> & { revision: number };

/** The latest answer, which a recent edit may have outrun. */
const verdict = cell<Verdict | null>(null);

export const lastVerdict = (): Verdict | null => verdict.get();

export function useVerdict(): Verdict | null {
  return useCell(verdict);
}

/** The errors that stop the runner; with none, the run reaches its first screen once it has its values. */
export function refusalsOf(said: Verdict | null): Issue[] {
  return (said?.issues ?? []).filter((issue) => issue.severity === 'error');
}

/** Names the study declares and nothing binds, which the run's link must give. */
export function waitsFor(said: Verdict | null): string[] {
  return said?.unbound ?? [];
}

/** How many reasons Run's tooltip lists before it counts the rest. */
const SHOWN = 3;

/** Lines for the composer's Run: that it cannot run, then the first reasons. */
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

/** What Run asks about first: the plan's problems less those the runner refuses, then the runner's own warnings. */
export function concernsOf(problems: Issue[], said: Verdict | null): Issue[] {
  const refused = new Set(refusalsOf(said).map(sameAs));
  const listed = new Set(problems.map(sameAs));
  const warned = (said?.issues ?? []).filter((issue) => issue.severity === 'warning' && !listed.has(sameAs(issue)));
  return [...problems.filter((problem) => !refused.has(sameAs(problem))), ...warned];
}

/** A run's values by name, as its link carries them. */
export type RunValues = Readonly<Record<string, string>>;

const ASKERS = new WeakMap<Editor, (values: RunValues) => Promise<Verdict | null>>();

/** Without `values`, the kept verdict while the study is unchanged; with some, asked now and kept nowhere. Null without
 *  an answer. */
export function askRunner(editor: Editor, values: RunValues = {}): Promise<Verdict | null> {
  return ASKERS.get(editor)?.(values) ?? Promise.resolve(null);
}

/** A burst of edits rests this long before the runner is asked again: it reads the whole study. */
const SETTLE_MS = 500;
/** How long the check page is given to load, and then to answer. */
const LOAD_MS = 8000;
const ANSWER_MS = 5000;

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('the runner did not answer in time')), ms);
    promise.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

/** Asks the check page as the study opens and changes; answers what stops that. */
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

  /** Kept unless a later revision has been answered meanwhile. */
  const keep = (revision: number, said: Verdict | null): void => {
    if (revision >= (verdict.get()?.revision ?? -1)) verdict.set(said);
  };

  /** Throws when the runner does not answer. */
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
      // An unserializable study mid-edit, or no answer: nothing is known of this revision, so it may be asked again.
      keep(revision, null);
      if (out?.revision === revision) out = undefined;
      return null;
    }
  };

  /** Kept nowhere, since the next run may give other values. */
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
