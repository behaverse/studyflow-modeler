import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { selectionCommands } from '@modeler/features/contextPad/actions';
import { ContextPadPanel } from '@modeler/features/contextPad/ContextPad';

/**
 * The context pad: the selection's own commands beside it, which the command palette also lists first. It opens the
 * palette's menus and holds the inspector's inline view, so it needs both.
 */
export const feature: Feature = {
  id: 'contextPad',
  label: t('Context pad'),
  description: t('The selection\'s own commands beside it, which the command palette lists first.'),
  needs: ['inspector', 'palette'],
  panels: [{ slot: 'canvas', Panel: ContextPadPanel }],
  selectionCommands: [selectionCommands],
};
