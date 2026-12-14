import { expect, test } from './e2e';

import { STORAGE_KEYS, storageKey } from '@core/storage';

import { VOCABULARIES } from './schemas';
import { addPaletteElement, gotoModeler, openCommandPalette } from './utils';
import { runAppCommand } from './appCommands';

test.describe('Studyflow modeler smoke', () => {
  test('loads the modeler shell, whose Schedule view opens in the drawer from the command palette', async ({ page }) => {
    await gotoModeler(page);

    await expect(page.getByRole('button', { name: /command palette/i })).toBeVisible();
    // A blank study opens on the composer's first step.
    const composer = page.getByTestId('composer');
    await expect(composer).toHaveAttribute('data-face', 'home');

    await openCommandPalette(page);
    const dialog = page.getByRole('dialog');
    // Unsearched, it lists what is at hand, the study's commands; the app menu's own are found by name.
    await expect(dialog.getByText(/^View$/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^New\b/ })).toHaveCount(0);
    await dialog.getByRole('textbox', { name: /search/i }).fill('new');
    await expect(dialog.getByRole('button', { name: /^New\b/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // A key opens it too: `/`, which the composer's prompt names, and ⌘K, which nothing shows.
    for (const key of ['/', 'ControlOrMeta+k']) {
      await page.keyboard.press(key);
      await expect(dialog.getByRole('textbox', { name: /search/i })).toHaveValue('');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }

    await expect(page.getByTestId('palette-root')).toBeVisible();
    // A tool's flyout stays in the page while it is closed, and is inert there.
    await expect(page.getByTestId('palette-flyout').first()).toBeAttached();
    await expect(page.locator('[data-testid="palette-flyout"]:not([inert])')).toHaveCount(0);
    await expect(page.getByTestId('inspector-shell')).toBeAttached();
    await expect(page.getByTestId('inspector-root')).toBeVisible();
    await expect(page.getByTestId('modeler-loading')).toHaveCount(0);

    // A first shape turns the composer to designing, with Run.
    await addPaletteElement(page, 'Activities', 'Task', { x: 340, y: 180 });
    await expect(composer).not.toHaveAttribute('data-face', 'home');
    await expect(composer.getByRole('button', { name: 'Run', exact: true })).toBeVisible();

    // The selection is one thing everywhere it shows. Escape closes the innermost thing first: the new task's name
    // editor, then the palette the composer opens on it (whose first group is the pad's commands), then the selection.
    await page.keyboard.press('Escape');
    await expect(composer).toHaveAttribute('data-face', 'selection');
    const prompt = page.getByTestId('composer-prompt');
    await prompt.click();
    await expect(page.getByRole('dialog').getByText(/^Selection$/)).toBeVisible();
    await page.keyboard.press('Escape');
    // The palette gives the focus back to the prompt it opened from, with the selection still there.
    await expect(prompt).toBeFocused();
    await expect(composer).toHaveAttribute('data-face', 'selection');
    await page.keyboard.press('Escape');
    await expect(composer).toHaveAttribute('data-face', 'design');
    // With nothing selected the inspector shows the study, called by its type while it has no name.
    await expect(page.getByTestId('inspector-root').getByRole('heading', { level: 1 })).toHaveText('Study');

    // Unsearched, the palette lists the views as the choices of one row, Show: the arrow keys walk down to the row and
    // along it, and Enter shows the choice they stand on.
    await openCommandPalette(page);
    const show = dialog.locator('[data-family="family-show"]');
    const second = (await show.getByRole('button').nth(1).getAttribute('aria-label'))!.replace(/^Show /, '');
    await expect(dialog.getByRole('textbox', { name: /search/i })).toBeFocused();
    for (let row = Number(await show.getAttribute('data-row-index')); row > 0; row -= 1) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    const views = page.getByTestId('views-dialog');
    await expect(views.getByRole('tab', { name: second })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(views).toBeHidden();

    // A press on a choice shows it: the schedule opens in the views dialog, a tab of it; Esc closes it, and the
    // composer's toggle opens the last view.
    await openCommandPalette(page);
    await show.getByRole('button', { name: 'Show Schedule' }).click();
    await expect(views.getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(views).toBeHidden();
    await composer.getByRole('button', { name: 'Views' }).click();
    await expect(views.getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
    // Like every dialog, it fills the window and stands back in the middle again.
    const middle = (await views.boundingBox())!;
    await views.getByRole('button', { name: 'Maximize' }).click();
    await expect.poll(async () => (await views.boundingBox())!.width).toBeGreaterThan(middle.width);
    await views.getByRole('button', { name: 'Restore' }).click();
    await expect.poll(async () => (await views.boundingBox())!.width).toBe(middle.width);
    await page.keyboard.press('Escape');
    await expect(views).toBeHidden();
  });

  test('Settings: Auto-save off drops the kept copy, a plugin switched off leaves the palette on reload and one switched on joins it at once, a change the browser cannot store still applies, with one warning, and Reset the app clears what it keeps', async ({ page }) => {
    await gotoModeler(page);
    const autosaved = () => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEYS.autosaveDiagram);
    await addPaletteElement(page, 'Activities', 'Task', { x: 340, y: 180 });
    await expect.poll(autosaved).not.toBeNull();
    await runAppCommand(page, 'settings');
    const autoSave = page.getByRole('combobox', { name: 'Auto-save' });
    await autoSave.selectOption('off');
    await expect.poll(autosaved).toBeNull();

    // Advanced lists every plugin that brings a vocabulary, a line each: its switch, or that it is required in its place.
    const settings = page.getByTestId('settings-view');
    await settings.getByRole('navigation').getByRole('button', { name: 'Advanced' }).click();
    for (const { plugin, required } of VOCABULARIES) {
      const line = settings.getByRole('row').filter({ has: page.getByRole('cell', { name: plugin, exact: true }) });
      await expect(line.getByRole('switch')).toHaveCount(required ? 0 : 1);
      if (required) await expect(line).toContainText('Required');
    }
    await settings.getByRole('switch', { name: 'reachy', exact: true }).click();
    await page.getByRole('button', { name: 'Reload Now' }).click();
    await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Add...' }).click();
    await expect(page.getByTestId('popup-menu-filter-cognitive')).toBeVisible();
    await expect(page.getByTestId('popup-menu-filter-reachy')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Switched back on, it loads at once, and the study stays as it was.
    await addPaletteElement(page, 'Activities', 'Task', { x: 340, y: 180 });
    await page.keyboard.press('Escape');
    await runAppCommand(page, 'settings');
    await settings.getByRole('navigation').getByRole('button', { name: 'Advanced' }).click();
    await settings.getByRole('switch', { name: 'reachy', exact: true }).click();
    await expect(settings.getByRole('switch', { name: 'reachy', exact: true })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Reload Now' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('g[data-element-type="bpmn:Task"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Add...' }).click();
    await expect(page.getByTestId('popup-menu-filter-reachy')).toBeVisible();
    await page.keyboard.press('Escape');

    // With the settings' writes blocked, a change still applies for the session, and that it was not kept is said once,
    // however many are not; Reset the App then takes what the app keeps, the settings stored before and a plugin's key
    // included, and the page goes by the defaults.
    const pluginKey = storageKey('kept-by-a-plugin');
    await page.evaluate((key) => localStorage.setItem(key, '1'), pluginKey);
    await page.evaluate((key) => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
        if (name === key) throw new DOMException('blocked', 'SecurityError');
        setItem.call(this, name, value);
      };
    }, STORAGE_KEYS.settings);
    await runAppCommand(page, 'settings');
    const snap = settings.getByRole('switch', { name: 'Snap to grid' });
    await snap.click();
    await expect(snap).not.toBeChecked();
    await snap.click();
    await expect(snap).toBeChecked();
    await settings.getByRole('navigation').getByRole('button', { name: 'Advanced' }).click();
    page.once('dialog', (dialog) => dialog.accept());
    await settings.getByRole('button', { name: 'Reset the App' }).click();
    await expect.poll(() => page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), [STORAGE_KEYS.settings, pluginKey])).toEqual([null, null]);
    await settings.getByRole('navigation').getByRole('button', { name: 'Editor' }).click();
    await expect(autoSave).toHaveValue('local');
    await expect(page.getByTestId('notices').getByText(/^Settings could not be saved: this browser blocks local storage/)).toHaveCount(1);
  });
});
