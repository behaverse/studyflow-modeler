import type { Page } from '@playwright/test';
import { expect, test } from './e2e';

import { ELEMENT_COLORS } from '@modeler/features/palette/popup/styleMenu';

import { addPaletteElement, gotoModeler, pressOnCanvas } from './utils';

const popup = (page: Page) => page.getByTestId('popup-menu');

/** The canvas may spell the hex in either case. */
const swatch = (label: string, half: 'fill' | 'stroke'): RegExp => new RegExp(`^${ELEMENT_COLORS.find((c) => c.label === label)![half]!}$`, 'i');

test.describe('App popup menus', () => {
  test('the Add panel finds, narrows, pins and adds what you pick, from the +, a double click and the append; the replace menu retypes as one undo step', async ({ page }) => {
    await gotoModeler(page);
    const add = page.getByRole('button', { name: 'Add...' });
    const entry = (id: string) => page.getByTestId(`popup-menu-entry-${id}`);

    // A pick arms a create gesture, as a tool does: the next click places it.
    await add.click();
    await page.getByTestId('popup-menu-search').fill('task');
    await expect(entry('create-cognitive:CognitiveTask')).toBeVisible();
    await expect(entry('create-reachy:LookAt')).toHaveCount(0);
    await page.getByTestId('popup-menu-filter-bpmn').click();
    await expect(entry('create-cognitive:CognitiveTask')).toHaveCount(0);
    await page.getByTestId('popup-menu-search').fill('service');
    await entry('create-Service').click();
    await expect(popup(page)).toHaveCount(0);
    await page.getByTestId('modeler-canvas').click({ position: { x: 340, y: 200 } });
    const service = page.locator('g[data-element-id^="ServiceTask_"]');
    await expect(service).toHaveCount(1);
    // A new task opens its label editor, which has the keys until Escape closes it; the task stays selected.
    await page.keyboard.press('Escape');

    // A pin puts a row in the tools column, as a tool; the + closes the panel it opened.
    await add.click();
    await page.getByTestId('popup-menu-search').fill('look');
    await page.getByTestId('popup-menu-pin-create-reachy:LookAt').click();
    await expect(page.getByTestId('popup-menu-pin-create-reachy:LookAt')).toHaveAttribute('aria-pressed', 'true');
    await add.click();
    await expect(popup(page)).toHaveCount(0);
    await expect(page.getByTestId('palette-root').getByRole('button', { name: 'Look At (Reachy Mini)' })).toBeVisible();

    // A template's card pictures what it drops.
    await add.click();
    await page.getByTestId('popup-menu-view-templates').click();
    const trial = page.locator('[data-testid^="popup-menu-entry-template-"]').filter({ hasText: 'Each trial' });
    await expect(trial.locator('img')).toHaveAttribute('src', /^blob:/);
    await trial.click();
    await page.getByTestId('modeler-canvas').click({ position: { x: 520, y: 160 } });
    await expect(page.locator('g[data-element-type="bpmn:SubProcess"]')).toHaveCount(1);
    await page.keyboard.press('Escape');

    // A double click on the canvas's background opens it there, and a pick lands there.
    await page.getByTestId('modeler-canvas').dblclick({ position: { x: 640, y: 420 } });
    await expect(page.getByTestId('popup-menu-search')).toHaveAttribute('placeholder', 'Add Here');
    await page.getByTestId('popup-menu-search').fill('exclusive');
    await page.keyboard.press('Enter');
    await expect(popup(page)).toHaveCount(0);
    await expect(page.locator('g[data-element-id^="ExclusiveGateway_"]')).toHaveCount(1);

    // The canvas's `a` key opens it on the selection, to append to it.
    await service.click();
    await pressOnCanvas(page, 'a');
    await expect(page.getByTestId('popup-menu-search')).toHaveAttribute('placeholder', /^Append to /);
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);

    // The pad's append entry opens it too, and a pick there appends at once, with no second click.
    await page.getByTestId('context-pad-append').click();
    await expect(popup(page)).toBeVisible();
    await page.getByTestId('popup-menu-search').fill('end');
    await entry('create-End').click();
    await expect(popup(page)).toHaveCount(0);
    await expect(page.locator('g[data-element-id^="EndEvent_"]')).toHaveCount(1);

    // A retype is one edit, so one undo puts it back.
    await service.click();
    await page.getByTestId('context-pad-replace').click();
    await expect(popup(page)).toBeVisible();
    await entry('create-User').click();
    await expect(service).toHaveCount(0);
    await expect(page.locator('g[data-element-id^="UserTask_"]')).toHaveCount(1);
    await pressOnCanvas(page, 'ControlOrMeta+z');
    await expect(service).toHaveCount(1);
    await expect(page.locator('g[data-element-id^="UserTask_"]')).toHaveCount(0);

    // The panel adds only while editing: asked for during a simulation it stays shut, and none waits for the stop.
    const app = page.getByTestId('modeler-app');
    // Run's first way, until another is picked, is the simulation.
    await page.getByTestId('run').click();
    await expect(app).toHaveClass(/simulation-active/);
    await page.getByTestId('modeler-canvas').dblclick({ position: { x: 640, y: 520 } });
    await expect(popup(page)).toHaveCount(0);
    await page.getByTitle(/stop/i).click();
    await expect(app).not.toHaveClass(/simulation-active/);
    await expect(popup(page)).toHaveCount(0);
  });

  test('the style menu sets colours and text styles on one element, and paints a multi-selection at once', async ({ page }) => {
    await gotoModeler(page);
    await addPaletteElement(page, 'Activities', 'Task', { x: 260, y: 200 });
    await page.keyboard.type('Read');
    await pressOnCanvas(page, 'Escape');
    await addPaletteElement(page, 'Activities', 'User', { x: 480, y: 200 });
    await pressOnCanvas(page, 'Escape');
    const task = page.locator('g[data-element-id^="Task_"]').first();
    const body = (prefix: string) => page.locator(`g[data-element-id^="${prefix}"] rect:not(.sf-outline)`).first();

    await task.click();
    await page.getByTestId('context-pad-set-color').click();
    const menu = popup(page);
    await expect(menu).toBeVisible();

    // The menu stays up and shows what is set, so colour and text styles are set in one sitting.
    await menu.getByTestId('popup-menu-entry-blue-color').click();
    await expect(body('Task_')).toHaveAttribute('fill', swatch('Blue', 'fill'));
    await expect(menu.getByTestId('popup-menu-entry-blue-color')).toHaveAttribute('aria-pressed', 'true');
    await expect(menu.getByTestId('popup-menu-entry-default-color')).toHaveAttribute('aria-pressed', 'false');

    const text = task.locator('text.sf-label').first();
    await menu.getByTestId('popup-menu-entry-bold').click();
    await expect(text).toHaveAttribute('font-weight', '700');
    await menu.getByTestId('popup-menu-entry-italic').click();
    await expect(text).toHaveAttribute('font-style', 'italic');
    await menu.getByTestId('popup-menu-entry-align-right').click();
    await expect(text).toHaveAttribute('text-anchor', 'end');
    await menu.getByTestId('popup-menu-entry-red-text-color').click();
    await expect(text).toHaveAttribute('fill', swatch('Red', 'stroke'));
    await expect(menu.getByTestId('popup-menu-entry-bold')).toHaveAttribute('aria-pressed', 'true');
    await expect(menu.getByTestId('popup-menu-entry-align-right')).toHaveAttribute('aria-pressed', 'true');
    await expect(menu.getByTestId('popup-menu-entry-align-left')).toHaveAttribute('aria-pressed', 'false');
    // Clicking the alignment it already has puts back the element's own default.
    await menu.getByTestId('popup-menu-entry-align-right').click();
    await expect(text).toHaveAttribute('text-anchor', 'middle');
    // Clicking the ink it already has puts back the element's stroke.
    await menu.getByTestId('popup-menu-entry-red-text-color').click();
    await expect(text).toHaveAttribute('fill', swatch('Blue', 'stroke'));
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    await task.click();
    await page.locator('g[data-element-id^="UserTask_"]').first().click({ modifiers: ['Shift'] });
    await page.getByTestId('context-pad-set-color').click();
    await page.getByTestId('popup-menu-entry-green-color').click();
    await page.keyboard.press('Escape');
    await expect(body('Task_')).toHaveAttribute('fill', swatch('Green', 'fill'));
    await expect(body('UserTask_')).toHaveAttribute('fill', swatch('Green', 'fill'));
  });
});
