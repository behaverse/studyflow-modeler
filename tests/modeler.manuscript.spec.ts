import { expect, test } from './e2e';

import { extractStudyflowFromPng, pngSize } from '@core/document/png';
import { extractStudyflowFromTiff, isTiff, tiffResolution, tiffSize } from '@core/document/tiff';
import { pixelsAcross, widthOnPaper } from '@modeler/app/export/printSize';

import { gotoModeler, readDownload, readDownloadText } from './utils';
import { runAppCommand } from './appCommands';

test('the Manuscript view writes the figure in the format chosen, with one Download: an editable SVG draw.io reopens, a PNG, and a TIFF at the size on paper it asks while it is chosen, each carrying the study', async ({ page }) => {
  await gotoModeler(page);
  await runAppCommand(page, 'view-manuscript');
  const dialog = page.getByTestId('views-dialog');
  await expect(dialog).toBeVisible();
  // The figure is shown as it will be written, and the draw.io file is offered beside the two images.
  await expect(dialog.getByRole('img', { name: /figure/i })).toBeVisible();
  await expect(page.getByTestId('manuscript-drawio')).toBeVisible();
  const download = page.getByTestId('manuscript-download');

  const svgDownload = page.waitForEvent('download');
  await page.getByTestId('manuscript-editable-svg').click();
  await download.click();
  const svg = await svgDownload;
  expect(svg.suggestedFilename()).toBe('diagram.svg');
  const svgText = await readDownloadText(svg);
  // Both payloads: the mxfile draw.io edits, and the BPMN that says what the picture is of.
  expect(svgText).toContain('content="&lt;mxfile');
  expect(svgText).toMatch(/<bpmn2?:definitions|<definitions/);

  const pngDownload = page.waitForEvent('download');
  await page.getByTestId('manuscript-figure-png').click();
  await download.click();
  const png = await pngDownload;
  expect(png.suggestedFilename()).toBe('diagram.png');
  const bytes = await readDownload(png);
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  // The study rides along, in the chunk a `.studyflow.png` keeps it in, so the figure reopens.
  expect(extractStudyflowFromPng(new Uint8Array(bytes))).toContain('schemas:');

  // The size on paper is the TIFF's alone, asked while it is the format chosen: the figure's width at 0.2 mm a unit, at
  // 300 dpi; the figure is the PNG, a pixel a unit.
  const width = page.getByTestId('export-print-width');
  await expect(width).toHaveCount(0);
  await page.getByTestId('manuscript-figure-tif').click();
  expect(Number(await width.getAttribute('data-units'))).toBe(pngSize(new Uint8Array(bytes)).width);
  await expect(page.getByTestId('export-print-dpi')).toHaveValue('300');
  await page.getByTestId('export-print-dpi').fill('72');
  const tifDownload = page.waitForEvent('download');
  await download.click();
  const tif = await tifDownload;
  expect(tif.suggestedFilename()).toBe('diagram.tif');
  const tifBytes = new Uint8Array(await readDownload(tif));
  expect(isTiff(tifBytes)).toBe(true);
  expect(tiffResolution(tifBytes)).toEqual({ x: 72, y: 72 });
  expect(tiffSize(tifBytes).width).toBe(pixelsAcross(widthOnPaper(pngSize(new Uint8Array(bytes)).width), 72));
  expect(extractStudyflowFromTiff(tifBytes)).toContain('schemas:');
});
