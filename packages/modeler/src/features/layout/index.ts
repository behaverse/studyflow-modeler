import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { LAYOUT_COMMANDS } from '@modeler/features/layout/table';

/** Auto Layout: the study laid out afresh in one of the canvas's formats. */
export const feature: Feature = {
  id: 'layout',
  label: t('Auto Layout'),
  description: t('The study laid out afresh: each part whichever way reads best, across the page, or down it.'),
  commands: LAYOUT_COMMANDS,
};

export * as bus from '@modeler/features/layout/commands';
