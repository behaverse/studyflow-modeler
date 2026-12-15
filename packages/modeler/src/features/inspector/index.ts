import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { InspectorShell, InspectorToggle } from '@modeler/features/inspector/InspectorPanels';

/** The panel of attributes at the right edge, and the inline inspector a step shows while that panel is closed. */
export const feature: Feature = {
  id: 'inspector',
  description: t('Element attributes'),
  panels: [{ slot: 'right', Panel: InspectorShell }, { slot: 'navbar-end', Panel: InspectorToggle }],
};

// For the context pad and a plugin's view of a step.
export { InlineInspector } from '@modeler/features/inspector/InlineInspector';
export { useInspectorShown, useInspectorWidth } from '@modeler/features/inspector/visibility';
