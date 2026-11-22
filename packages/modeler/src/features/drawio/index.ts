import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { DRAWIO_FORMATS } from '@modeler/features/drawio/drawio';

/** The figure as draw.io and as an SVG another editor can change: formats the manuscript's view writes. */
export const feature: Feature = {
  id: 'drawio',
  label: t('draw.io and editable SVG'),
  description: t('The figure as a draw.io file, and as an SVG another editor can change.'),
  // Its formats are figures, which the manuscript's view writes.
  needs: ['manuscript'],
  exports: DRAWIO_FORMATS,
};
