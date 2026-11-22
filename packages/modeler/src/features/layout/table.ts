import type { Command } from '@modeler/app/commands/table';
import { LAYOUT_FORMATS } from '@modeler/features/layout/commands';

const warnOnFailure = (error: unknown) => console.warn('Auto layout failed', error);

/** A command for each format, in the order the palette lists them. */
export const LAYOUT_COMMANDS: Command[] = LAYOUT_FORMATS.map(({ format, label, icon, keywords }) => ({
  id: `auto-layout-${format}`,
  group: 'View',
  label,
  icon,
  keywords,
  run: (context) => context.send({ type: 'AutoLayout', format }).catch(warnOnFailure),
}));
