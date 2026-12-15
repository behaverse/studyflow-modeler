import { expect, test } from './e2e';

import { examplePath, gotoModeler, openCommandPalette } from './utils';

// `sklearn_pipeline` ships both kinds: `select_model` collapsed with a `bpmndi:BPMNDiagram` of its own, `prepare_data`
// expanded on its parent's plane. Both must behave alike.

async function openExample(page: import('@playwright/test').Page): Promise<void> {
  await gotoModeler(page);
  await page.getByTestId('open-file-input').setInputFiles(examplePath('sklearn_pipeline'));
  await expect(page.locator('g[data-element-id="select_model"]')).toBeVisible();
}

const drilldown = (page: import('@playwright/test').Page) => page.getByTestId('context-pad-drilldown');

test.describe('sub-process drill-down', () => {
  test('the badge enters a sub-process and the breadcrumb leads back, whichever way its contents are stored', async ({ page }) => {
    await openExample(page);
    const shape = (id: string) => page.locator(`g[data-element-id="${id}"]`);
    const crumbs = page.getByTestId('drilldown-breadcrumbs');
    // An expanded container is selected by its caption: a click on its body would land on a child.
    const CASES: [id: string, click: { position?: { x: number; y: number } }, inside: string, outside: string][] = [
      ['select_model', {}, 'cross_validate', 'prepare_data'],
      ['prepare_data', { position: { x: 12, y: 12 } }, 'select_features', 'select_model'],
    ];
    for (const [id, click, inside, outside] of CASES) {
      // Select first: the badge is offered on the selected container.
      await shape(id).click(click);
      await drilldown(page).click();

      await expect(shape(inside), id).toBeVisible();
      await expect(shape(outside), id).toBeHidden();
      await expect(crumbs, id).toContainText('scikit-learn pipeline');
      await expect(crumbs, id).toContainText(id);

      // At the root there is no trail.
      await page.getByTestId('breadcrumb-sklearn_pipeline').click();
      await expect(shape(outside), id).toBeVisible();
      await expect(crumbs, id).toHaveCount(0);
    }
  });

  test('the command palette finds a step by name and shows it, inside the sub-process that holds it', async ({ page }) => {
    await openExample(page);
    await expect(page.locator('g[data-element-id="cross_validate"]')).toBeHidden();
    await openCommandPalette(page);
    await page.getByRole('dialog').getByRole('textbox').fill('cross_val');
    await page.getByRole('dialog').getByRole('button', { name: /cross_validate/ }).click();

    await expect(page.getByTestId('breadcrumb-select_model')).toBeVisible();
    await expect(page.locator('g[data-element-id="cross_validate"]')).toHaveClass(/selected/);
    await expect(page.locator('g[data-element-id="cross_validate"]')).toBeInViewport();
  });
});
