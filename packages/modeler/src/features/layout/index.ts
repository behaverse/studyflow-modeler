/** Auto Layout lays the study out afresh as one edit, then fits the view. */
import type { LayoutFormat } from '@canvas/index.ts';
import type { Command, CommandFamily } from '@modeler/app/commands/table';
import type { Feature } from '@modeler/app/feature';
import { notify } from '@modeler/app/noticeStore';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** In the palette's order; `mixed` lays each part whichever way reads best. */
const FORMATS: readonly { format: LayoutFormat; label: string; choice?: string; icon: string; keywords: string }[] = [
  { format: 'mixed', label: t('Auto Layout'), icon: ICONS.layout, keywords: 'tidy arrange clean up mixed readable best fit wrap lines' },
  { format: 'horizontal', label: t('Auto Layout: Horizontal'), choice: t('Horizontal'), icon: ICONS.layoutHorizontal, keywords: 'tidy arrange clean up across left to right' },
  { format: 'vertical', label: t('Auto Layout: Vertical'), choice: t('Vertical'), icon: ICONS.layoutVertical, keywords: 'tidy arrange clean up down top to bottom' },
];

/** One palette row, the two directions its choices. */
const FAMILY: CommandFamily = { id: 'auto-layout', label: t('Auto Layout'), icon: ICONS.layout };

export const feature: Feature = {
  id: 'layout',
  description: t('Auto layout'),
  commands: FORMATS.map(({ format, label, choice, icon, keywords }): Command => ({
    id: `auto-layout-${format}`,
    group: 'View',
    label,
    icon,
    keywords,
    family: FAMILY,
    choice,
    run: ({ modeler }) => {
      const result = modeler.study.layout({ format });
      // A format the study cannot take says why.
      if (!result.ok) notify('warning', t('{label} did not run: {reason}.', { label, reason: result.reason ?? '' }));
      else modeler.canvas.zoom('fit');
    },
  })),
};
