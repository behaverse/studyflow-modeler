import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { LINKML_FORMATS } from '@modeler/features/linkml/linkml';

export const feature: Feature = {
  id: 'linkml',
  description: t('LinkML export'),
  exports: LINKML_FORMATS,
};
