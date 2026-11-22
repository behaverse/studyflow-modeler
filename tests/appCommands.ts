import type { Page } from '@playwright/test';

import { commandById } from '@modeler/app/commands/table';

import { runPaletteCommand } from './utils';

/**
 * Runs an app command (`packages/modeler/src/app/commands/table.ts`) from the palette, found by the label the table gives it,
 * so a spec names a command by its id and a new label is written once. Apart from `utils.ts`, which the packages' specs
 * share and which reads none of the modeler.
 */
export async function runAppCommand(page: Page, id: string): Promise<void> {
  const { label } = commandById(id);
  if (typeof label !== 'string') throw new Error(`'${id}' is named by the app's state: find it with runPaletteCommand.`);
  await runPaletteCommand(page, label);
}
