import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ChecklistView } from '@modeler/features/checklist/Checklist';

export const feature: Feature = {
  id: 'checklist',
  description: t('Checklist view'),
  views: [{ id: 'checklist', label: t('Checklist'), icon: ICONS.checkbox, keywords: 'todo tasks review', View: ChecklistView }],
};
