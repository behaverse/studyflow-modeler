import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { InspectorShell, InspectorToggle } from '@modeler/features/inspector/InspectorPanels';

/**
 * The inspector: the panel at the right edge that shows the selected element's attributes, and the inline inspector a
 * selected step shows on the canvas while the panel is closed. A skill adds sections under its tabs (`sections`).
 */
export const feature: Feature = {
  id: 'inspector',
  label: t('Inspector'),
  description: t('The selected element\'s attributes, at the right edge or under the selection.'),
  panels: [{ slot: 'right', Panel: InspectorShell }, { slot: 'navbar-end', Panel: InspectorToggle }],
};

export * as bus from '@modeler/features/inspector/commands';

// What the context pad and the storyboard skill show of it.
export { InlineInspector } from '@modeler/features/inspector/InlineInspector';
export { useInspectorShown, useInspectorWidth } from '@modeler/features/inspector/visibility';
