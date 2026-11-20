import { STORAGE_KEYS } from '@core/storage';
import { expect, test } from './e2e';

import { gotoModeler, pastePng, runPaletteCommand } from './utils';

/** A skill turned on in Settings while a study is open: the study is read again with it, where it stands. */

test('a skill turned on is loaded into the open study, which keeps its pasted image, and the templates are drawn with it', async ({ page }) => {
  // Reachy Mini off, as a person who switched it off left it.
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ disabledSchemas: ['reachy'], showInspector: true }));
  }, STORAGE_KEYS.settings);
  await gotoModeler(page);
  const dialog = page.getByTestId('gallery-dialog');
  /** How many glyphs the card of a template that uses the skill draws: the skill's own are among them once it is on. */
  const glyphs = async (): Promise<number> => {
    await runPaletteCommand(page, /^New/);
    await dialog.getByRole('button', { name: 'All templates' }).click();
    const thumb = page.getByTestId('example-reachy_session').getByTestId('example-thumb');
    await expect(thumb).toHaveAttribute('src', /^blob:/);
    const drawn = await thumb.evaluate(async (img: HTMLImageElement) => (await (await fetch(img.src)).text()).match(/data-icon-key/g)?.length ?? 0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    return drawn;
  };
  const before = await glyphs();

  const image = page.locator('[data-element-id] image');
  await pastePng(page, 64, 32);
  await expect(image).toHaveCount(1);

  await runPaletteCommand(page, /^Settings/);
  await page.getByRole('button', { name: 'Extensions' }).click();
  await page.getByRole('switch', { name: 'Load the Reachy Mini elements' }).click();
  await expect(page.getByRole('switch', { name: 'Load the Reachy Mini elements' })).toBeChecked();
  await page.keyboard.press('Escape');

  // The study is the one that was open: the image pasted on it is held beside its text, and comes with it.
  await page.getByRole('button', { name: 'Add...' }).click();
  await expect(page.getByTestId('popup-menu-filter-reachy')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('href', /^data:image\/png;base64,/);

  expect(await glyphs(), 'the card is drawn again, with the skill\'s glyphs').toBeGreaterThan(before);
});
