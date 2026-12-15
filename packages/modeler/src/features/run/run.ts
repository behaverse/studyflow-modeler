/** Run in the browser. The runner is asked first (`verdict.ts`), so no tab opens on a study it would turn away. */
import type { Issue } from '@core/checks';
import { clearDiagramHandoff, createDiagramHandoff } from '@core/storage';
import { cell, useCell } from '@modeler/app/cell';
import { askRunner, concernsOf, lastVerdict, refusalsOf, waitsFor, type RunValues, type Verdict } from '@modeler/features/run/verdict';
import { notify } from '@modeler/app/noticeStore';
import { problemsOf } from '@modeler/app/composer/hooks';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** `said` is the runner's answer with the card's values, null until asked; its answer with none the card reads live. */
export type RunQuestion = { problems: Issue[]; said: Verdict | null };

const question = cell<RunQuestion | null>(null);
/** Set while a run is handed over, so a second press opens no second tab. */
const starting = cell(false);
/** Kept while the page is open, so the next run starts from them. */
const values = cell<RunValues>({});

export const dismissRunQuestion = (): void => question.set(null);

export function useRunQuestion(): RunQuestion | null {
  return useCell(question);
}

export function useRunValues(): RunValues {
  return useCell(values);
}

export function giveRunValue(name: string, value: string): void {
  values.set({ ...values.get(), [name]: value });
  // What the runner said of the values before says nothing of these.
  const asked = question.get();
  if (asked?.said) question.set({ ...asked, said: null });
}

/** Opens the runner with `given` on its link, unless it refuses the study or waits for values: the card says so. */
export async function startRun(modeler: Editor, given: RunValues = {}): Promise<void> {
  if (starting.get()) return;
  starting.set(true);
  // Claimed before the first `await`, while the press still counts as a user gesture: the browser allows no tab later.
  const target = window.open('', '_blank');
  try {
    // Asked now, so a recent edit counts; a runner that does not answer stops nothing.
    const said = await askRunner(modeler, given);
    if (refusalsOf(said).length > 0 || waitsFor(said).length > 0) {
      target?.close();
      question.set({ problems: problemsOf(modeler), said: Object.keys(given).length > 0 ? said : null });
      return;
    }
    question.set(null);
    await openRunner(modeler, target, given);
  } catch (err) {
    notify('error', err instanceof Error ? err.message : t('Could not start the runner. Try again, or reload the page.'));
  } finally {
    starting.set(false);
  }
}

/** Asks again after a fix made in the card: the plan's checks and the runner. */
export function recheckRunQuestion(modeler: Editor): void {
  if (!question.get()) return;
  question.set({ problems: problemsOf(modeler), said: null });
  void askRunner(modeler);
}

/** A refusal, a value the study waits for or a plan problem opens the card; with none, the press runs. */
export function pressRun(modeler: Editor): void {
  const problems = problemsOf(modeler);
  const said = lastVerdict();
  const asks = refusalsOf(said).length > 0 || waitsFor(said).length > 0 || concernsOf(problems, said).length > 0;
  if (asks) question.set({ problems, said: null });
  else void startRun(modeler);
}

const POPUP_BLOCKED = t('Could not open the runner. Allow pop-ups for this site and try again.');

/** `target` is null where the browser refused a tab. The link carries no seed: the runner takes the study's own. */
async function openRunner(modeler: Editor, target: Window | null, given: RunValues): Promise<void> {
  if (!target) throw new Error(POPUP_BLOCKED);
  let xml: string;
  try {
    xml = await modeler.study.toXml();
  } catch (err) {
    target.close();
    throw err;
  }
  const { id, result } = createDiagramHandoff(xml);
  if (result !== 'ok') {
    target.close();
    clearDiagramHandoff(id);
    throw new Error(result === 'quota'
      ? t('Could not start the runner: browser storage is full. Reset the app from Settings > Advanced and try again.')
      : t('Could not start the runner. Allow it for this site and try again.'));
  }
  // `diagram` last, so the runner's own name wins over a study's; absolute, as the blank tab's base is `about:blank`.
  const url = new URL(`./run/?${new URLSearchParams({ ...given, diagram: id })}`, window.location.href).href;
  try {
    target.location.replace(url);
  } catch {
    // A tab the user closed while the study was written out.
    clearDiagramHandoff(id);
    throw new Error(POPUP_BLOCKED);
  }
}
