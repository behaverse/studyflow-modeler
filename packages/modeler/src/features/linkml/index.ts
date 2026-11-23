import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { LINKML_FORMATS } from '@modeler/features/linkml/linkml';

/** The study's data as a LinkML schema, among Save's interchange formats. */
export const feature: Feature = {
  id: 'linkml',
  description: t('The study\'s data as a LinkML schema.'),
  exports: LINKML_FORMATS,
};
