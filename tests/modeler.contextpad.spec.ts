import type { Locator, Page } from '@playwright/test';
import { expect, test } from './e2e';

import { addPaletteElement, gotoModeler, pressOnCanvas } from './utils';

const pad = (page: Page): Locator => page.getByTestId('context-pad');
const entry = (page: Page, action: string): Locator => page.getByTestId(`context-pad-${action}`);

/** A quarter along the path: the middle holds the flow's + button, and a flat flow's box centre can round onto a shape. */
async function pointOnPath(locator: Locator): Promise<{ x: number; y: number }> {
  return locator.evaluate((el) => {
    const path = el as unknown as SVGPathElement;
    const point = path.getPointAtLength(path.getTotalLength() / 4);
    const screen = point.matrixTransform(path.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
}

const ghost = (page: Page): Locator => page.locator('.sf-append-preview');

test.describe('The context pad', () => {
  test('an append entry ghosts what its click makes, the pad follows the selection, and on a flow it toggles the default', async ({ page }) => {
    await gotoModeler(page);
    await addPaletteElement(page, 'Activities', 'Task', { x: 260, y: 220 });
    await pressOnCanvas(page, 'Escape');
    await addPaletteElement(page, 'Activities', 'User', { x: 560, y: 220 });
    await pressOnCanvas(page, 'Escape');
    const task = page.locator('g[data-element-id^="Task_"]').first();
    const target = entry(page, 'append.end-event');
    await task.click();

    // One ghost holds both the shape and the flow the click would make; nothing is committed yet.
    await expect(ghost(page)).toHaveCount(0);
    await target.hover();
    await expect(ghost(page)).toHaveCount(1);
    await expect(ghost(page).locator('.sf-ghost')).toHaveCount(1);
    await expect(ghost(page).locator('.sf-append-preview-line')).toHaveCount(1);
    await expect(page.locator('g[data-element-id^="EndEvent_"]')).toHaveCount(0);
    await expect(page.getByTestId('context-pad-tooltip')).toHaveText(/end event/i);

    // Leaving takes both away.
    await page.mouse.move(10, 10);
    await expect(ghost(page)).toHaveCount(0);
    await expect(page.getByTestId('context-pad-tooltip')).toHaveCount(0);

    // Selecting elsewhere moves the pad from under the pointer; the `mouseleave` that never comes must not strand the ghost.
    await target.hover();
    await expect(ghost(page)).toHaveCount(1);
    await page.locator('g[data-element-id^="UserTask_"]').first().click();
    await expect(ghost(page)).toHaveCount(0);

    await page.getByTestId('modeler-canvas').click({ position: { x: 60, y: 60 } });
    await expect(pad(page)).toHaveCount(0);
    await task.click();
    await expect(pad(page)).toBeVisible();

    // A default flow is marked by the slash at its start.
    await target.click();
    await expect(page.locator('g[data-element-id^="EndEvent_"]')).toHaveCount(1);
    const flowLine = page.locator('svg.sf-canvas g.sf-connection .sf-connection-line').first();
    const mid = await pointOnPath(flowLine);
    await page.mouse.click(mid.x, mid.y);
    // An entry is named in its own words, as written: not respelled as an attribute's name ("Re route").
    await expect(entry(page, 'flow.reroute')).toHaveAttribute('aria-label', 'Re-route');
    await entry(page, 'flow.toggle-default').click();
    await expect(flowLine).toHaveAttribute('marker-start', /^url\(#/);
    await entry(page, 'flow.toggle-default').click();
    await expect(flowLine).not.toHaveAttribute('marker-start', /./);
  });
});
