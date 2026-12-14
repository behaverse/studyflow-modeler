import { expect, test } from './e2e';

import { gotoModeler, pressOnCanvas, textContrast } from './utils';
import { runAppCommand } from './appCommands';

/** A study one run has stamped: the run itself on the document, and each step it executed. */
const RUN_STAMPED = `id: run_stamped
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Run_Stamped:
  type: Process
  name: run stamped
  extensionElements:
    - type: studyflow:Study
    - type: prov:Activity
      action: executed
      when: "2026-09-01T10:00:00Z"
      run: demo
      seed: 42
  flowElements:
    Fit:
      type: Task
      name: fit
      extensionElements:
        - type: prov:Activity
          action: executed
          when: "2026-09-01T10:00:01Z"
          run: demo
      bounds: 100 100 100 80
    Score:
      type: Task
      name: score
      extensionElements:
        - type: prov:Activity
          action: executed
          when: "2026-09-01T10:00:02Z"
          run: demo
      bounds: 300 100 100 80
    Flow_Fit_Score: Fit -> Score
`;

test('the provenance view lists a run\'s records, `p` filters it to the selection, and invalidating a record marks it and undoes', async ({ page }) => {
  await gotoModeler(page);
  await page.getByTestId('open-file-input').setInputFiles({
    name: 'run_stamped.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(RUN_STAMPED),
  });
  const view = page.getByTestId('views-dialog');
  const rows = view.getByTestId('provenance-log').getByRole('listitem');

  // From the palette, the whole timeline, oldest first: the run's stamp, then the steps it executed, each by its name
  // (the study's, the step's), never its id.
  await runAppCommand(page, 'view-provenance');
  await expect(view).toContainText('git -C runs/demo log');
  await expect(rows).toHaveText([/^executed\s*run stamped/, /^executed\s*fit/, /^executed\s*score/]);
  // The times stand in one column, whether or not a row offers to invalidate its record.
  const times = rows.getByText(/^\d{4}-\d\d-\d\d /);
  await expect(times).toHaveCount(3);
  const rights = await times.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().right)));
  expect(new Set(rights).size, `right edges ${rights}`).toBe(1);
  await view.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(view).toBeHidden();

  // `p` on a selected step opens its own records alone.
  await page.locator('g[data-element-id="Fit"]').click();
  await pressOnCanvas(page, 'p');
  await expect(view.getByRole('button', { name: 'Clear Provenance Filter' })).toBeVisible();
  await expect(rows).toHaveText([/^executed\s*fit/]);

  // Invalidating keeps the record and appends a marker under it, where the next run branches; undo takes it back.
  const invalidate = view.getByRole('button', { name: 'Invalidate executed record of fit' });
  await invalidate.click();
  await expect(rows).toHaveText([/^executed\s*fit/, /^invalidated\s*fit\s*branches here/]);
  await expect(invalidate).toHaveCount(0);
  // What became of a record is its mark's shape, which the line under the trail spells out: the record and its marker
  // wear the cross, in their branch's colour.
  await expect(view.getByTestId('provenance-legend')).toHaveText(/ran.*kept from an earlier run.*invalidated/);
  expect(await rows.locator('[data-mark]').evaluateAll((marks) => marks.map((mark) => mark.getAttribute('data-mark')))).toEqual(['invalidated', 'invalidated']);
  // Both are red now, and their times still read on the red tint.
  for (const time of await rows.getByText(/^\d{4}-\d\d-\d\d /).all()) expect(await textContrast(time)).toBeGreaterThan(4.5);
  await view.getByRole('button', { name: 'Undo' }).click();
  await expect(rows).toHaveText([/^executed\s*fit/]);
  await expect(invalidate).toBeVisible();
});
