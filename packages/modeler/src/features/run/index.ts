import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { RunQuestion } from '@modeler/features/run/RunQuestion';
import { RUN_COMMANDS } from '@modeler/features/run/table';
import { useRunStops, watchRunner } from '@modeler/features/run/verdict';

/** Run in the browser, one of the composer's ways to run: off, saying why, while the runner would refuse the study. */
export const feature: Feature = {
  id: 'run',
  description: t('Run in the browser'),
  attach: watchRunner,
  commands: RUN_COMMANDS,
  runs: [{ command: 'run', useStops: useRunStops }],
  panels: [{ slot: 'composer', Panel: RunQuestion }],
};
