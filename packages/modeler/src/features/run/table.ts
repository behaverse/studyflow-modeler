import type { Command } from '@modeler/app/commands/table';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';
import { pressRun } from '@modeler/features/run/run';

export const RUN_COMMANDS: Command[] = [
  {
    id: 'run',
    group: 'Run',
    label: t('Run'),
    icon: ICONS.run,
    // The composer's own press: it asks first when the plan has problems, and claims the runner's tab in this gesture.
    run: (context) => pressRun(context.modeler),
  },
];
