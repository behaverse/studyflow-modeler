/**
 * Run in the browser: the study in the runner, in a tab of its own. One press for every place that runs it (the
 * composer's Run, the palette's command). The runner itself says whether it would start the study (`verdict.ts`):
 * while it would not, a press opens no tab and the composer lists what stops it (`RunQuestion.tsx`). A study that
 * expects values of the link that opens it is asked for them, a plan with problems the runner still starts asks first,
 * and Run Anyway goes on.
 */
import type { Issue } from '@core/checks';
import { cell, useCell } from '@modeler/app/cell';
import { openRunnerTab } from '@modeler/features/run/commands';
import { askRunner, concernsOf, lastVerdict, refusalsOf, waitsFor, type RunValues, type Verdict } from '@modeler/features/run/verdict';
import { notify } from '@modeler/app/noticeStore';
import { executeCommand } from '@modeler/app/editor/bus';
import { problemsOf } from '@modeler/app/composer/hooks';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** Run's card, while it is up: the plan's problems as it last read them, and what the runner said of the study opened
 *  with the values the card gave it, nothing until it is asked. What it says of the study with no values, the card
 *  reads live. */
export type RunQuestion = { problems: Issue[]; said: Verdict | null };

const question = cell<RunQuestion | null>(null);
/** A run is being handed to the runner: a second press then opens no second tab. */
const starting = cell(false);
/** The values the card was given, by name: kept while the page is open, so the next run starts from them. */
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

/**
 * Opens the runner on the study as it stands, with the values `given` on its link, unless the runner would turn it away
 * or still waits for a value: then the card says so. Called inside the press, which the runner's tab needs.
 */
export async function startRun(modeler: Editor, given: RunValues = {}): Promise<void> {
  if (starting.get()) return;
  starting.set(true);
  // Claimed before the first `await`, while the press still counts as a user gesture.
  const target = openRunnerTab();
  try {
    // Asked of the study as it now stands, so an edit a moment ago counts; a runner that does not answer stops nothing.
    const said = await askRunner(modeler, given);
    if (refusalsOf(said).length > 0 || waitsFor(said).length > 0) {
      target?.close();
      question.set({ problems: problemsOf(modeler), said: Object.keys(given).length > 0 ? said : null });
      return;
    }
    question.set(null);
    await executeCommand(modeler, { type: 'OpenRunner', target, values: given });
  } catch (err) {
    notify('error', err instanceof Error ? err.message : t('Could not start the runner. Try again, or reload the page.'));
  } finally {
    starting.set(false);
  }
}

/** The question asked again of the study as it now stands, after a fix made in it: the plan's checks, and the runner. */
export function recheckRunQuestion(modeler: Editor): void {
  if (!question.get()) return;
  question.set({ problems: problemsOf(modeler), said: null });
  void askRunner(modeler);
}

/**
 * Run pressed. The plan's checks are read now, so an edit a moment ago counts. What the runner last said stops it, a
 * value it waits for is asked for, or a problem asks first, all in the card; with none of them it runs.
 */
export function pressRun(modeler: Editor): void {
  const problems = problemsOf(modeler);
  const said = lastVerdict();
  const asks = refusalsOf(said).length > 0 || waitsFor(said).length > 0 || concernsOf(problems, said).length > 0;
  if (asks) question.set({ problems, said: null });
  else void startRun(modeler);
}
