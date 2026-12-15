import { expect, type Page } from '@playwright/test';

import { openCommandPalette } from './utils';

/** Runs a command from the palette by its id, which the search matches whatever the label says, wherever it is declared. */
export async function runAppCommand(page: Page, id: string): Promise<void> {
  await openCommandPalette(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /search/i }).fill(id);
  const row = dialog.locator(`[data-command="${id}"]`);
  await expect(row).toBeVisible();
  await row.click();
}
