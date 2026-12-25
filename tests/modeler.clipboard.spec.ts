import type { Page } from '@playwright/test';
import { expect, test } from './e2e';

import { extractPastedImagesFromPng, extractStudyflowFromPng } from '@core/document/png';

import { addPaletteElement, exportDiagram, gotoModeler, labelEditor, pastePng, pressOnCanvas, readDownload, readDownloadText, studyName, unsavedQuestion } from './utils';

/** Fired with a clipboard of its own, as the browser fires it for its shortcuts, so the machine's clipboard is left alone. */
async function clipboardEvent(page: Page, type: 'copy' | 'paste', text = ''): Promise<string> {
  return page.getByTestId('modeler-canvas').locator('svg[tabindex]').evaluate((svg, [kind, held]) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', held);
    svg.dispatchEvent(new ClipboardEvent(kind, { clipboardData, bubbles: true, cancelable: true }));
    return clipboardData.getData('text/plain');
  }, [type, text] as const);
}

test('a copied task pastes under the pointer, selected, and a duplicate lands beside it', async ({ page }) => {
  await gotoModeler(page);
  await addPaletteElement(page, 'Activities', 'Task', { x: 300, y: 220 });
  await pressOnCanvas(page, 'Escape');
  const tasks = page.locator('g[data-element-id^="Task_"]');
  const selected = page.locator('g[data-element-id^="Task_"][class*="selected"]');
  await tasks.first().click();

  const yaml = await clipboardEvent(page, 'copy');
  expect(yaml).toContain('type: Task');

  const canvas = (await page.getByTestId('modeler-canvas').boundingBox())!;
  const pointer = { x: canvas.x + 600, y: canvas.y + 400 };
  await page.mouse.move(pointer.x, pointer.y);
  await clipboardEvent(page, 'paste', yaml);
  await expect(tasks).toHaveCount(2);
  await expect(selected).toHaveCount(1);
  const box = (await selected.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - pointer.x)).toBeLessThan(10);
  expect(Math.abs(box.y + box.height / 2 - pointer.y)).toBeLessThan(10);

  await pressOnCanvas(page, 'ControlOrMeta+d');
  await expect(tasks).toHaveCount(3);
  await pressOnCanvas(page, 'ControlOrMeta+z');
  await expect(tasks).toHaveCount(2);
});

test('a pasted PNG shows, is saved in a .studyflow.png, opens again from it, and stays out of every other file', async ({ page }) => {
  await gotoModeler(page);
  const image = page.locator('[data-element-id] image');

  await pastePng(page, 320, 160);
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('href', /^data:image\/png;base64,/);
  await expect(page.locator('[data-element-id][class*="selected"] image'), 'selected, as a paste is').toHaveCount(1);
  await expect(page.getByText('Only a .studyflow.png keeps a pasted image'), 'the file being worked on would not keep it').toBeVisible();

  // Its text is an id, so a double click opens no editor on it.
  await image.dblclick();
  await expect(labelEditor(page)).toHaveCount(0);

  // The browser's copy holds text alone, and would come back linked to the file without the image.
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).some((value) => value.includes('<bpmn:definitions')))).toBe(false);

  const yaml = await readDownloadText(await exportDiagram(page, 'studyflow'));
  expect(yaml).not.toContain('image/png');
  await expect(page.getByText('leaves out the image pasted on the canvas')).toBeVisible();
  expect(await readDownloadText(await exportDiagram(page, 'svg'))).not.toContain('<image');

  const png = await readDownload(await exportDiagram(page, 'png'));
  expect(extractStudyflowFromPng(png)).toContain('textFormat: image/png');
  expect(extractPastedImagesFromPng(png).size).toBe(1);
  // In the picture itself, as a reader who never opens the modeler sees it.
  const reddened = await page.evaluate(async (url) => {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
    const context = canvas.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] === 0xc0 && data[i + 1] === 0x39 && data[i + 2] === 0x2b) count += 1;
    return count;
  }, `data:image/png;base64,${png.toString('base64')}`);
  expect(reddened, 'all 320 by 160 pixels of it').toBeGreaterThan(320 * 160 * 0.9);

  // Back from a file that has it, and the same again after another save: the bytes, not the last drawing of them.
  await page.getByTestId('open-file-input').setInputFiles({ name: 'with-image.studyflow.png', mimeType: 'image/png', buffer: png });
  await expect(studyName(page)).toHaveValue('with-image');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('href', /^data:image\/png;base64,/);
  const again = await readDownload(await exportDiagram(page, 'png'));
  expect(extractPastedImagesFromPng(again)).toEqual(extractPastedImagesFromPng(png));

  // Opening a file that holds none leaves none behind.
  await page.getByTestId('open-file-input').setInputFiles({ name: 'plain.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(yaml, 'utf8') });
  await expect(studyName(page)).toHaveValue('plain');
  await expect(image).toHaveCount(0);

  // Pasted there and saved before another study takes its place, it goes into a PNG: the YAML it opened from drops it, so
  // a download of that is no save.
  await pastePng(page, 320, 160);
  await expect(image).toHaveCount(1);
  const without = page.waitForEvent('download');
  await page.keyboard.press('ControlOrMeta+s');
  expect((await without).suggestedFilename()).toBe('plain.studyflow.yaml');
  const saved = page.waitForEvent('download');
  await page.getByTestId('open-file-input').setInputFiles({ name: 'another.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(yaml, 'utf8') });
  await unsavedQuestion(page).getByRole('button', { name: 'Save...' }).click();
  expect((await saved).suggestedFilename()).toBe('plain.studyflow.png');
  expect(extractPastedImagesFromPng(await readDownload(await saved)).size).toBe(1);
  await expect(studyName(page)).toHaveValue('another');
});
