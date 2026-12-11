import { expect, test } from './e2e';

import { addPluginElement, gotoModeler } from './utils';
import { runAppCommand } from './appCommands';

/** A plugin installed beside the CLI (`studyflow plugin add`): `studyflow ui` serves its schema as
 * `installed-plugins.json`, and the modeler loads it with its own, its elements in the palette; Settings lists it as
 * installed, with no switch, since the CLI alone removes it. */

const SCHEMA = `name: Lab rig
prefix: lab
uri: http://example.org/lab
description: A rig the lab drives.
types:
  - name: Rig
    description: A step the lab's rig runs.
    superClass:
      - bpmn:Task
    meta:
      icon: iconify ph--robot
    properties:
      - name: platform
        isAttr: true
        type: String
`;

test('the modeler loads the schema of a plugin installed beside the CLI', async ({ page }) => {
  await page.route('**/installed-plugins.json', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify([{ plugin: 'lab', description: 'The lab rig.', schema: 'lab/lab.moddle.yaml', source: SCHEMA }]),
  }));
  await gotoModeler(page);

  await addPluginElement(page, 'Lab rig', 'Rig', { x: 400, y: 300 });
  // Dropped and selected, the new step is the installed schema's type.
  await expect(page.getByTestId('inspector-root')).toContainText('Rig');

  await runAppCommand(page, 'settings');
  const settings = page.getByTestId('settings-view');
  await settings.getByRole('navigation').getByRole('button', { name: 'Advanced' }).click();
  const line = settings.getByRole('row').filter({ has: page.getByRole('cell', { name: 'lab', exact: true }) });
  await expect(line).toContainText('A rig the lab drives.');
  await expect(line).toContainText('Installed');
  await expect(line.getByRole('switch')).toHaveCount(0);
});
