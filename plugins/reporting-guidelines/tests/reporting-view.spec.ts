import { expect, test } from '@tests/e2e';

import { STORAGE_KEYS } from '@core/storage';
import { examplePath, gotoModeler, openCommandPalette, readDownloadText, studyName } from '@tests/utils';
import { runAppCommand } from '@tests/appCommands';

/** The plugin's documents as views of the study: what each draws is pinned by reporting-documents.unit.spec.ts. */

test('each document of the guidelines in use is a tab of the views dialog under its guideline\'s name, shows its drawing, saves it, and goes with its extension', async ({ page }) => {
  await gotoModeler(page);
  await page.getByTestId('open-file-input').setInputFiles(examplePath('spirit2025'));
  await expect(studyName(page)).toHaveValue('SPIRIT 2025 trial protocol');
  await runAppCommand(page, 'view-reporting-consort-2025-flow');

  const dialog = page.getByTestId('views-dialog');
  const figure = dialog.getByTestId('reporting-figure');
  // A tab a document, among the dialog's own, under its guideline's name; inside, the document's full name over the
  // picture, drawn from the study that is open.
  await expect(dialog.getByRole('tab', { name: 'CONSORT' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('heading', { name: 'CONSORT 2025 · Participant flow' })).toBeVisible();
  await expect(figure).toHaveAttribute('alt', 'CONSORT 2025: Participant flow');
  await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await dialog.getByRole('tab', { name: 'SPIRIT' }).click();
  await expect(dialog.getByRole('heading', { name: 'SPIRIT 2025 · Schedule' })).toBeVisible();
  await expect(figure).toHaveAttribute('alt', 'SPIRIT 2025: Schedule');
  await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  // The download is the picture shown, named for the study and the document.
  const download = page.waitForEvent('download');
  await dialog.getByTestId('reporting-download').click();
  const svg = await download;
  expect(svg.suggestedFilename()).toBe('SPIRIT 2025 trial protocol.spirit-2025-schedule.svg');
  const text = await readDownloadText(svg);
  expect(text).toContain('<title>SPIRIT 2025 schedule of enrollment, interventions and assessments: SPIRIT 2025 trial protocol</title>');
  expect(text).toContain('>Intervention: cognitive training</text>');

  // The documents are the plugin's: with its extension switched off, nothing draws one, and their commands go.
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ disabledSchemas: ['reporting'] })), STORAGE_KEYS.settings);
  await page.reload();
  await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
  await openCommandPalette(page);
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Show Schedule/ })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Show (CONSORT|SPIRIT)/ })).toHaveCount(0);
});
