import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { DRAWIO_FORMATS } from '@modeler/features/drawio/drawio';

export const feature: Feature = {
  id: 'drawio',
  description: t('draw.io and SVG export'),
  // Its formats are figures, which the manuscript's view writes.
  needs: ['manuscript'],
  exports: DRAWIO_FORMATS,
};
