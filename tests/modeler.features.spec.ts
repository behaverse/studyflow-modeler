import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

import { STORAGE_KEYS } from '@core/storage';

import { runAppCommand } from './appCommands';
import { expect, test } from './e2e';
import { gotoModeler, openCommandPalette } from './utils';

/** The app's own features, as `features/index.ts` lists them: each one's id is its folder's name. */
const FEATURE_IDS = [...readFileSync(join(process.cwd(), 'packages/modeler/src/features/index.ts'), 'utf8')
  .matchAll(/^import \* as \w+ from '\.\/([\w-]+)\/index\.ts';$/gm)].map((m) => m[1]);

/** What the page says went wrong as it loads and runs: an uncaught error, or one it logs. */
function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

/** The app as a person who switched `disabled` off on the Advanced page has it. */
async function gotoWithout(page: Page, disabled: readonly string[]): Promise<void> {
  await page.addInitScript(([key, value]) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }, [STORAGE_KEYS.settings, JSON.stringify({ showInspector: true, disabledFeatures: disabled })] as const);
  await gotoModeler(page);
}

async function openAdvancedPage(page: Page) {
  await runAppCommand(page, 'settings');
  const settings = page.getByTestId('settings-view');
  await settings.getByRole('navigation').getByRole('button', { name: 'Advanced' }).click();
  return settings;
}

test('a feature switched off on the Advanced page is gone after the reload, and back once switched on again', async ({ page }) => {
  await gotoModeler(page);
  let settings = await openAdvancedPage(page);
  // A feature that needs one switched off is held off with it, and marks the need that holds it.
  await settings.getByRole('switch', { name: 'inspector', exact: true }).click();
  await expect(settings.getByRole('switch', { name: 'contextPad', exact: true })).toBeDisabled();
  await expect(settings.getByRole('switch', { name: 'contextPad', exact: true })).not.toBeChecked();
  await expect(settings.getByRole('row', { name: /contextPad/ }).getByTitle('Off')).toHaveText('inspector');
  await settings.getByRole('switch', { name: 'inspector', exact: true }).click();
  await expect(settings.getByRole('switch', { name: 'contextPad', exact: true })).toBeEnabled();

  await expect(settings.getByRole('switch', { name: 'schedule', exact: true })).toBeChecked();
  await settings.getByRole('switch', { name: 'schedule', exact: true }).click();
  await expect(settings.getByText('Applies after a reload.')).toBeVisible();
  await settings.getByRole('button', { name: 'Reload now' }).click();
  await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });

  // Neither its Show command nor its tab is offered; the other views are.
  await openCommandPalette(page);
  const palette = page.getByRole('dialog');
  await palette.getByRole('textbox', { name: /search/i }).fill('view-');
  await expect(palette.locator('[data-command="view-schedule"]')).toHaveCount(0);
  await palette.locator('[data-command="view-checklist"]').click();
  const views = page.getByTestId('views-dialog');
  await expect(views.getByRole('tab', { name: 'Checklist' })).toHaveAttribute('aria-selected', 'true');
  await expect(views.getByRole('tab', { name: 'Schedule' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  settings = await openAdvancedPage(page);
  await expect(settings.getByRole('switch', { name: 'schedule', exact: true })).not.toBeChecked();
  await settings.getByRole('switch', { name: 'schedule', exact: true }).click();
  await settings.getByRole('button', { name: 'Reload now' }).click();
  await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
  await runAppCommand(page, 'view-schedule');
  await expect(page.getByTestId('views-dialog').getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
});

for (const id of FEATURE_IDS) {
  test(`the app loads clean with ${id} off`, async ({ page }) => {
    const errors = errorsOf(page);
    await gotoWithout(page, [id]);
    expect(errors).toEqual([]);
  });
}

test('the app loads clean with every feature off: the core alone', async ({ page }) => {
  const errors = errorsOf(page);
  await gotoWithout(page, FEATURE_IDS);
  await expect(page.getByTestId('composer')).toBeVisible();
  expect(errors).toEqual([]);
});
