import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ReportingView } from '@modeler/features/reporting/Reporting';

/**
 * The reporting documents a guideline asks for, drawn from the study by the skills in use. The view is offered only
 * while one draws a document, and found by the guideline's and the document's names.
 */
export const feature: Feature = {
  id: 'reporting',
  label: t('Reporting'),
  description: t('The documents a reporting guideline asks for, drawn from the study.'),
  views: [{
    id: 'reporting',
    label: t('Reporting'),
    icon: ICONS.reporting,
    keywords: (context) => `guideline consort spirit diagram ${context.documents.map((document) => `${document.guideline} ${document.label}`).join(' ')}`,
    when: (context) => context.documents.length > 0,
    View: ReportingView,
  }],
};
