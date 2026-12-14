import type { Command, CommandFamily } from '@modeler/app/commands/table';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';
import { LAYOUT_FORMATS } from '@modeler/features/layout/commands';

const warnOnFailure = (error: unknown) => console.warn('Auto layout failed', error);

/** The formats, a choice each of how to lay the study out: Auto Layout is the row, and the two directions its choices. */
const AUTO_LAYOUT: CommandFamily = { id: 'auto-layout', label: t('Auto Layout'), icon: ICONS.layout };

/** A command for each format, in the order the palette lists them. */
export const LAYOUT_COMMANDS: Command[] = LAYOUT_FORMATS.map(({ format, label, choice, icon, keywords }) => ({
  id: `auto-layout-${format}`,
  group: 'View',
  label,
  icon,
  keywords,
  family: AUTO_LAYOUT,
  choice,
  run: (context) => context.send({ type: 'AutoLayout', format }).catch(warnOnFailure),
}));
