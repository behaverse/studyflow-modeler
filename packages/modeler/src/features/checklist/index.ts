import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ChecklistView } from '@modeler/features/checklist/Checklist';

/** The checklists: a view of the study's checklists, ticked and added to in one place. */
export const feature: Feature = {
  id: 'checklist',
  description: t('Checklist view'),
  views: [{ id: 'checklist', label: t('Checklist'), icon: ICONS.checkbox, keywords: 'todo tasks review', View: ChecklistView }],
};
