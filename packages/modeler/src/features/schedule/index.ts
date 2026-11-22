import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ScheduleView } from '@modeler/features/schedule/Schedule';

/** The schedule: a view of every step that has an onset, a duration or a progress, on one timeline. */
export const feature: Feature = {
  id: 'schedule',
  label: t('Schedule'),
  description: t('Every step with an onset, a duration or a progress, on one timeline.'),
  views: [{ id: 'schedule', label: t('Schedule'), icon: ICONS.schedule, keywords: 'timeline gantt durations', View: ScheduleView }],
};
