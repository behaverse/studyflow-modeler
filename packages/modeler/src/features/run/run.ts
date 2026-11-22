/**
 * Run, the real one: the study in the runner, in a tab of its own. One press for every place that runs it (the
 * composer's button, the palette's command), so a plan with problems asks first wherever Run is pressed: the
 * composer shows the question (`RunQuestion.tsx`), and Run anyway goes on.
 */
import type { Issue } from '@core/checks';
import { cell, useCell } from '@modeler/app/cell';
import { openRunnerTab } from '@modeler/features/run/commands';
import { notify } from '@modeler/app/noticeStore';
import { executeCommand } from '@modeler/app/editor/bus';
import { problemsOf } from '@modeler/app/composer/hooks';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** The problems Run is asking about, while it asks. */
const question = cell<Issue[] | null>(null);
/** A run is being handed to the runner: a second press then opens no second tab. */
const starting = cell(false);

export const dismissRunQuestion = (): void => question.set(null);

export function useRunQuestion(): Issue[] | null {
  return useCell(question);
}

/** Opens the runner on the study as it stands. Called inside the press, which the runner's tab needs. */
export async function startRun(modeler: Editor): Promise<void> {
  question.set(null);
  if (starting.get()) return;
  starting.set(true);
  // Claimed before the first `await`, while the press still counts as a user gesture.
  const target = openRunnerTab();
  try {
    await executeCommand(modeler, { type: 'OpenRunner', target });
  } catch (err) {
    notify('error', err instanceof Error ? err.message : t('Could not start the runner. Try again, or reload the page.'));
  } finally {
    starting.set(false);
  }
}

/** The question asked again of the plan as it now stands, after a fix made in it. */
export function recheckRunQuestion(modeler: Editor): void {
  if (question.get()) question.set(problemsOf(modeler));
}

/** Run pressed: the checks are read now, so an edit a moment ago counts; with problems it asks, else it runs. */
export function pressRun(modeler: Editor): void {
  const issues = problemsOf(modeler);
  if (issues.length > 0) question.set(issues);
  else void startRun(modeler);
}
