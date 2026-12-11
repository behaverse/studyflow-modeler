import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { RunQuestion } from '@modeler/features/run/RunQuestion';
import { RUN_COMMANDS } from '@modeler/features/run/table';
import { useRunStops, watchRunner } from '@modeler/features/run/verdict';

/**
 * Run in the browser, one of the ways of the composer's Run: the study opened in the browser runner, which is asked
 * first whether it would start it (`verdict.ts`). While it would not, this way is off and says why. A plan with
 * problems the runner still starts is asked about, and a study that expects values of its link is asked for them, in
 * a card the composer holds over whichever face it shows.
 */
export const feature: Feature = {
  id: 'run',
  description: t('Opens the study in the runner.'),
  attach: watchRunner,
  commands: RUN_COMMANDS,
  runs: [{ command: 'run', useStops: useRunStops }],
  panels: [{ slot: 'composer', Panel: RunQuestion }],
};

export * as bus from '@modeler/features/run/commands';
