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
    run: (context) => pressRun(context.modeler),
  },
];
