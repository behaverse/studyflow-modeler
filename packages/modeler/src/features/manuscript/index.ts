import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ManuscriptView } from '@modeler/features/manuscript/Manuscript';

/** The manuscript: a view of the study as a paper's figure, in the formats a journal takes. */
export const feature: Feature = {
  id: 'manuscript',
  label: t('Manuscript'),
  description: t('The study as a paper\'s figure, in the formats a journal takes.'),
  views: [{ id: 'manuscript', label: t('Manuscript'), icon: ICONS.manuscript, keywords: 'figure svg png tiff drawio paper export', View: ManuscriptView }],
};
