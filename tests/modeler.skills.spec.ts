import { STORAGE_KEYS } from '@core/storage';
import { expect, test } from './e2e';

import { gotoModeler, pastePng } from './utils';
import { runAppCommand } from './appCommands';

/** A skill turned on in Settings while a study is open: the study is read again with it, where it stands. */

test('a skill turned on is loaded into the open study, which keeps its pasted image, and the templates are drawn with it', async ({ page }) => {
  // Cognitive off, as a person who switched it off left it.
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ disabledSchemas: ['cognitive'], showInspector: true }));
  }, STORAGE_KEYS.settings);
  await gotoModeler(page);
  const dialog = page.getByTestId('gallery-dialog');
  /** How many glyphs the card of a template that uses the skill draws: the skill's own are among them once it is on. */
  const glyphs = async (): Promise<number> => {
    await runAppCommand(page, 'new');
    await dialog.getByRole('button', { name: 'All templates' }).click();
    const thumb = page.getByTestId('example-counterbalanced_order').getByTestId('example-thumb');
    await expect(thumb).toHaveAttribute('src', /^blob:/);
    const drawn = await thumb.evaluate(async (img: HTMLImageElement) => (await (await fetch(img.src)).text()).match(/data-icon-key/g)?.length ?? 0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    return drawn;
  };
  /** How many pictures the Add panel's card of another skill's template (EEG) shows, one that holds steps of this skill. */
  const pictures = async (): Promise<number> => {
    await page.getByRole('button', { name: 'Add...' }).click();
    await page.getByTestId('popup-menu-view-templates').click();
    const card = page.locator('[data-testid^="popup-menu-entry-template-"]').filter({ hasText: 'EEG session' });
    await expect(card).toBeVisible();
    const shown = await card.locator('img').count();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('popup-menu')).toHaveCount(0);
    return shown;
  };
  const before = await glyphs();
  expect(await pictures(), 'a template holding the skill\'s steps cannot be drawn without it').toBe(0);

  const image = page.locator('[data-element-id] image');
  await pastePng(page, 64, 32);
  await expect(image).toHaveCount(1);

  await runAppCommand(page, 'settings');
  await page.getByTestId('settings-view').getByRole('navigation').getByRole('button', { name: 'Skills' }).click();
  await page.getByRole('switch', { name: 'Load the Cognitive elements' }).click();
  await expect(page.getByRole('switch', { name: 'Load the Cognitive elements' })).toBeChecked();
  await page.keyboard.press('Escape');

  // The study is the one that was open: the image pasted on it is held beside its text, and comes with it.
  await page.getByRole('button', { name: 'Add...' }).click();
  await expect(page.getByTestId('popup-menu-filter-cognitive')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('href', /^data:image\/png;base64,/);

  expect(await glyphs(), 'the card is drawn again, with the skill\'s glyphs').toBeGreaterThan(before);
  expect(await pictures(), 'and so is the template\'s picture, which had none').toBe(1);
});
