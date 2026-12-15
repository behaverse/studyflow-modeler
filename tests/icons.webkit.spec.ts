import { expect, test } from '@playwright/test';

import { gotoModeler } from './utils';
import { runAppCommand } from './appCommands';

// WebKit paints no CSS mask inside a `<foreignObject>`, which iconify's classes paint with, so each glyph must be a
// nested `<svg>`.
test('every canvas icon paints something in WebKit — no masked glyph', async ({ page }) => {
  await gotoModeler(page);
  await runAppCommand(page, 'new');
  await page.getByTestId('example-cognitive_battery').click();
  await expect(page.locator('g[data-element-id="Task_NBack"]')).toBeVisible();

  const icons = await page.evaluate(() => ({
    inline: document.querySelectorAll('svg.sf-icon').length,
    // A class the stylesheet does not know stays a foreignObject, where the mask breaks.
    css: [...document.querySelectorAll('foreignObject.icon-container div[data-icon-class]')].map((div) => {
      const style = getComputedStyle(div);
      return {
        iconClass: div.getAttribute('data-icon-class'),
        masked: style.maskImage !== 'none' && style.maskImage !== '',
        painted: style.backgroundImage !== 'none' && style.backgroundImage !== '',
      };
    }),
  }));

  expect(icons.inline, 'the battery draws several icons').toBeGreaterThan(3);
  expect(icons.css).toEqual([]);
});
