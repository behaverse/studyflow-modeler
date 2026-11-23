import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { DRAWIO_FORMATS } from '@modeler/features/drawio/drawio';

/** The figure as draw.io and as an SVG another editor can change: formats the manuscript's view writes. */
export const feature: Feature = {
  id: 'drawio',
  description: t('The figure as draw.io, and as editable SVG.'),
  // Its formats are figures, which the manuscript's view writes.
  needs: ['manuscript'],
  exports: DRAWIO_FORMATS,
};
