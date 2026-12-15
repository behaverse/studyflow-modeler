import type { Locator, Page } from '@playwright/test';
import { expect, test } from './e2e';

import { addPaletteElement, gotoModeler } from './utils';

// What a drop does is the canvas specs'; this reads the computed styles a person sees while the pointer is down.

const canvasSvg = (page: Page): Locator => page.getByTestId('modeler-canvas').locator('svg.sf-canvas');

function styleOf(locator: Locator, property: 'cursor' | 'fill' | 'backgroundColor'): Promise<string> {
  // (tests are typechecked without the DOM lib, hence the `any`)
  return locator.evaluate((el: any, name) => el.ownerDocument.defaultView.getComputedStyle(el)[name], property);
}

/** A drag's verdict tint on a shape's body, by its strongest channel: green takes, red refuses. */
async function verdictTint(shape: Locator): Promise<'green' | 'red' | 'none'> {
  const fill = await styleOf(shape.locator(':scope > :first-child:not(.sf-outline), :scope > .sf-outline + *').first(), 'fill');
  const [r, g] = (fill.match(/[\d.]+/g) ?? []).map(Number);
  if (r === undefined || g === undefined) return 'none';
  return g > r ? 'green' : 'red';
}

test('a drag shows its verdict under the pointer: a target that takes it, empty space, a target that refuses it', async ({ page }) => {
  await gotoModeler(page);
  // A new task's name editor has the keys: Escape closes it and keeps the task selected.
  await addPaletteElement(page, 'Activities', 'Task', { x: 300, y: 220 });
  await page.keyboard.press('Escape');
  await page.getByTestId('context-pad-append.end-event').click();
  await addPaletteElement(page, 'Activities', 'User', { x: 700, y: 400 });
  await page.keyboard.press('Escape');
  const task = page.locator('g[data-element-id^="Task_"]').first();
  await task.click();
  await page.getByTestId('context-pad-append.text-annotation').click();
  const note = page.locator('g[data-element-id^="TextAnnotation_"]').first();
  await expect(note).toHaveCount(1);

  await task.click();
  await page.getByTestId('context-pad-connect').hover();
  await page.mouse.down();
  const userTask = page.locator('g[data-element-id^="UserTask_"]').first();
  const over = (await userTask.boundingBox())!;
  await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2, { steps: 12 });
  await expect(canvasSvg(page)).toHaveAttribute('data-connect-status', 'ok');
  await expect(userTask).toHaveClass(/sf-drop-ok/);
  expect(await verdictTint(userTask)).toBe('green');
  expect(await styleOf(userTask, 'cursor')).toBe('crosshair');

  // Over empty space the whole canvas washes pale red, as there is no shape to tint.
  await page.mouse.move(700, 620, { steps: 12 });
  await expect(canvasSvg(page)).toHaveAttribute('data-connect-status', 'pending');
  expect(await styleOf(canvasSvg(page), 'cursor')).toBe('not-allowed');
  expect(await styleOf(canvasSvg(page), 'backgroundColor')).not.toBe('rgba(0, 0, 0, 0)');
  await page.mouse.up();
  // Nothing survives the gesture.
  await expect(page.locator('.sf-drop-ok, .sf-drop-not-ok')).toHaveCount(0);
  await expect(canvasSvg(page)).not.toHaveAttribute('data-connect-status', /.*/);

  // A text annotation is never a sequence flow's target.
  const line = page.locator('g[data-element-id^="SequenceFlow_"], g[data-element-id^="Flow_"]').first()
    .locator('.sf-connection-line');
  const points = (await line.getAttribute('data-waypoints'))!;
  const [lastX, lastY] = points.split(' ').pop()!.split(',').map(Number);
  const end = await canvasSvg(page).evaluate((el: any, p: { x: number; y: number }) => {
    const svg = el as SVGSVGElement;
    const point = svg.createSVGPoint();
    point.x = p.x;
    point.y = p.y;
    const at = point.matrixTransform(svg.getScreenCTM()!);
    return { x: at.x, y: at.y };
  }, { x: lastX, y: lastY });
  // No pad may sit over the flow: clear the selection, select the flow just short of its end, then grab the end.
  await page.getByTestId('modeler-canvas').click({ position: { x: 60, y: 60 } });
  await page.mouse.click(end.x - 12, end.y);
  await page.mouse.move(end.x, end.y);
  await page.mouse.down();
  const onto = (await note.boundingBox())!;
  await page.mouse.move(onto.x + onto.width / 2, onto.y + onto.height / 2, { steps: 12 });
  await expect(canvasSvg(page)).toHaveAttribute('data-connect-status', 'rejected');
  await expect(note).toHaveClass(/sf-drop-not-ok/);
  expect(await verdictTint(note)).toBe('red');
  expect(await styleOf(note, 'cursor')).toBe('not-allowed');
  await page.mouse.up();
  await expect(line).toHaveAttribute('data-waypoints', points);
  await expect(canvasSvg(page)).not.toHaveAttribute('data-connect-status', /.*/);
});
