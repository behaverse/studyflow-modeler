import type { Command } from '@modeler/app/commands/table';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';
import { pressRun } from '@modeler/features/run/run';

export const RUN_COMMANDS: Command[] = [
  {
    id: 'run',
    group: 'Run',
    label: t('Run in the Browser'),
    // It opens elsewhere, in a tab of its own.
    icon: ICONS.openOut,
    keywords: 'runner participant tab start',
    // The composer's own press: it says why while the runner would turn the study away, asks first when the plan has
    // problems or the study expects values, and claims the runner's tab in this gesture.
    run: (context) => pressRun(context.modeler),
  },
];
