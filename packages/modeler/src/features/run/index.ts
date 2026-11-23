import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { RunButton } from '@modeler/features/run/RunButton';
import { RunQuestion } from '@modeler/features/run/RunQuestion';
import { RUN_COMMANDS } from '@modeler/features/run/table';

/**
 * Run: the study opened in the browser runner, after the question Run asks of a plan with problems, which the
 * composer holds over whichever face it shows.
 */
export const feature: Feature = {
  id: 'run',
  description: t('Opens the study in the runner.'),
  commands: RUN_COMMANDS,
  panels: [{ slot: 'design', Panel: RunButton }, { slot: 'composer', Panel: RunQuestion }],
};

export * as bus from '@modeler/features/run/commands';
