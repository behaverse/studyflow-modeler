import { expect, type Page } from '@playwright/test';

import { openCommandPalette } from './utils';

/**
 * Runs an app command from the palette by its id, which the palette's search matches and its row carries
 * (`data-command`), as `packages/cli/src/convert.ts` finds Save As: a spec names a command by its id, whatever its label
 * says, and reads no table, so a command declared in a feature is found as one declared in the core.
 */
export async function runAppCommand(page: Page, id: string): Promise<void> {
  await openCommandPalette(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /search/i }).fill(id);
  const row = dialog.locator(`[data-command="${id}"]`);
  await expect(row).toBeVisible();
  await row.click();
}
