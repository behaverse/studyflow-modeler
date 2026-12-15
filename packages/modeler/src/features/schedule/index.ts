import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ScheduleView } from '@modeler/features/schedule/Schedule';

export const feature: Feature = {
  id: 'schedule',
  description: t('Schedule view'),
  views: [{ id: 'schedule', label: t('Schedule'), icon: ICONS.schedule, keywords: 'timeline gantt durations', View: ScheduleView }],
};
