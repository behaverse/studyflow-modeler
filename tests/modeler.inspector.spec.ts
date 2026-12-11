import * as yaml from 'js-yaml';

import { expect, test } from './e2e';

import { addPaletteElement, addPluginElement, exportDiagram, gotoModeler, pressOnCanvas, readDownloadText, setSelectedElementName } from './utils';
import { runAppCommand } from './appCommands';

test("inspector fields: an optional one opens when ticked and clears unticked, a name is drawn, Enter in a checklist adds the next item and a tick checks it off in the Checklist view, and a many-valued enum's tick is stored", async ({ page }) => {
  await gotoModeler(page);
  const inspector = page.getByTestId('inspector-root');
  const toggle = inspector.getByRole('checkbox', { name: 'Version' });
  const field = inspector.locator('[name="studyflow:version"]');

  // Ticked and not yet typed into, the study holds no version, and the field stays open.
  await toggle.click();
  await expect(toggle).toBeChecked();
  await field.fill('1.2');
  await expect(field).toHaveValue('1.2');

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(field).toHaveCount(0);

  // A long name wraps in its field and keeps the title to one line, so letting go of the field moves nothing below it:
  // the next press lands where it was aimed.
  await page.locator('[name="bpmn:name"]').fill('Within-subject cognitive battery with a timed break and a NASA-TLX survey at the end');
  await inspector.getByRole('button', { name: 'Add another item' }).first().click();
  await expect(inspector.locator('[name^="studyflow:authors["]')).toHaveCount(1);

  await addPaletteElement(page, 'Activities', 'Task', { x: 340, y: 180 });
  await setSelectedElementName(page, 'Review Task');
  await expect(page.getByTestId('modeler-canvas')).toContainText('Review Task');

  // The field's label names every item's textbox, so the items are told apart by position.
  await page.getByRole('tab', { name: /documentation/i }).click();
  const items = page.getByRole('textbox', { name: /^Checklist / });
  await page.getByRole('button', { name: /add checklist item/i }).click();
  await expect(items.first()).toBeFocused();
  await items.first().fill('consent');
  await items.first().press('Enter');

  await expect(items).toHaveCount(2);
  await expect(items.nth(1)).toBeFocused();

  // A ticked item is checked off in the study, where the Checklist view gathers every element's list; a tick there
  // checks it off too, and a new item goes on the selected element's list.
  await items.nth(1).fill('debrief');
  await inspector.getByRole('checkbox', { name: 'Check consent' }).check();
  await runAppCommand(page, 'view-checklist');
  const view = page.getByTestId('views-dialog');
  await expect(view).toContainText('Review Task');
  await expect(view).toContainText('1 of 2 done');
  await expect(view.getByRole('checkbox', { name: 'consent' })).toBeChecked();
  await view.getByRole('checkbox', { name: 'debrief' }).check();
  await expect(view).toContainText('2 of 2 done');
  await view.getByRole('textbox', { name: 'New checklist item' }).fill('pay');
  await view.getByRole('textbox', { name: 'New checklist item' }).press('Enter');
  await expect(view).toContainText('2 of 3 done');
  await view.getByRole('button', { name: 'Close', exact: true }).click();

  // A many-valued enum is a checkbox per literal, and a tick lands in the study.
  await addPluginElement(page, 'Reachy Mini', 'Interaction Recording', { x: 340, y: 380 });
  await inspector.getByRole('tab', { name: 'Reachy Mini' }).click();
  await inspector.getByRole('checkbox', { name: 'Audio' }).check();
  const study = yaml.load(await readDownloadText(await exportDiagram(page, 'studyflow'))) as any;
  const recording = Object.values<any>(study.Study_1.elements).find((element) => element.extensions?.['reachy:InteractionRecording']);
  expect(recording.extensions['reachy:InteractionRecording'].streams).toEqual(['audio']);
});

test('closed, the inspector leaves a step the inline inspector on the canvas: its id, read-only, and the fields its schema marks, with All Properties to open the rest; the composer names the selection as the canvas would, its id on hover', async ({ page }) => {
  await gotoModeler(page, { inspector: false });
  await expect(page.getByTestId('inspector-root')).toBeHidden();
  await addPaletteElement(page, 'Activities', 'Task', { x: 340, y: 180 });
  await page.keyboard.press('Escape');

  const card = page.getByTestId('inline-inspector');
  // The name is edited on the canvas, so the card leads with the id, which is shown and not typed over.
  await expect(card.locator('[name="bpmn:name"]')).toHaveCount(0);
  await expect(card.locator('[name="bpmn:id"]')).toHaveJSProperty('readOnly', true);
  const id = await card.locator('[name="bpmn:id"]').inputValue();
  // A step nobody named is called by its type.
  await expect(page.getByRole('button', { name: 'Clear the selection' }).locator('..').getByTitle(id)).toHaveText('Task');
  await card.locator('[name="studyflow:duration"]').fill('PT5M');
  await card.locator('[name="studyflow:duration"]').press('Tab');

  // The inspector opens on the step, holding what the card wrote; the pad is a pad again.
  await page.getByRole('button', { name: 'All Properties' }).click();
  const inspector = page.getByTestId('inspector-root');
  await inspector.getByRole('tab', { name: 'Schedule' }).click();
  await expect(inspector.locator('[name="studyflow:duration"]')).toHaveValue('PT5M');
  await expect(card).toHaveCount(0);
});

test("the code modals: a schema's columns are saved as the table is left, in the format picked, which the schema then names, and a script's code in the language picked; each modal's save is one undo step", async ({ page }) => {
  await gotoModeler(page);
  const inspector = page.getByTestId('inspector-root');
  const dialog = page.getByRole('dialog');

  await addPluginElement(page, 'Core', 'Schema', { x: 340, y: 180 });
  await page.keyboard.press('Escape');
  await addPaletteElement(page, 'Activities', 'Script', { x: 340, y: 380 });
  await page.keyboard.press('Escape');
  await inspector.getByRole('tab', { name: 'Execution' }).click();
  await inspector.getByRole('button', { name: /^Edit / }).click();
  await dialog.getByRole('combobox').selectOption('python');
  await dialog.locator('textarea').fill('print(42)');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByTestId('modeler-canvas').click({ position: { x: 340, y: 180 } });
  await inspector.getByRole('tab', { name: 'Data' }).click();
  await inspector.getByRole('button', { name: 'Edit Columns' }).click();
  await expect(dialog.getByRole('radio', { name: 'CSVW JSON-LD' })).toBeChecked();
  // Three columns, the last moved up past the second and the first removed.
  for (const name of ['rt', 'trial', 'acc']) {
    await dialog.getByRole('button', { name: 'Add Column' }).click();
    await dialog.getByPlaceholder('column_name').last().fill(name);
  }
  await dialog.getByRole('combobox').last().selectOption('number');
  await dialog.getByTitle('Move Up').last().click();
  await dialog.getByTitle('Remove Column').first().click();
  await dialog.getByRole('radio', { name: 'LinkML YAML' }).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);

  const exported = async () => {
    const elements = Object.values<any>((yaml.load(await readDownloadText(await exportDiagram(page, 'studyflow'))) as any).Study_1.elements);
    return { schema: elements.find((element) => element.extensions?.['studyflow:Schema']).extensions['studyflow:Schema'], script: elements.find((element) => element.type === 'ScriptTask') };
  };
  let { schema, script } = await exported();
  expect(schema.format).toBe('linkml');
  // A YAML body is spelled as YAML in the file, as the modeler writes it.
  expect(Object.entries(schema.body.classes.TableRow.attributes)).toEqual([['acc', { range: 'number' }], ['trial', { range: 'string' }]]);
  expect(script).toMatchObject({ scriptFormat: 'python', script: 'print(42)' });

  // A modal saves what it edits as one edit, the columns and their format, the code and its language: an undo per
  // modal takes back each whole, the stamp the save left with the last (`app/provenance/trail.ts`).
  for (let i = 0; i < 2; i++) await pressOnCanvas(page, 'ControlOrMeta+z');
  ({ schema, script } = await exported());
  expect([schema.format, schema.body, script.script, script.scriptFormat]).toEqual([undefined, undefined, undefined, undefined]);
});
