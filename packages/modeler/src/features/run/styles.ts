import { control } from '@modeler/app/composer/styles';
import { button, divider, material, space } from '@modeler/app/ui/styles';

/** Run's button and its question, in the composer's control family (`control`). */
export const run = {
  /** The real run, in the runner: secondary, since it leaves the modeler. */
  button: `${control.secondary} max-sm:hidden`,
  /** Run's question, over the composer's right end, where Run sits. */
  card: `absolute bottom-full right-0 mb-1.5 z-[240] w-80 max-h-72 overflow-y-auto ${space.list} ${material.menu}`,
  footer: `flex justify-end gap-1.5 px-1.5 pt-2 pb-0.5 mt-1 border-t ${divider.edge}`,
  cancel: `${button.base} ${button.secondary}`,
  runAnyway: `${button.base} ${button.primary}`,
} as const;
