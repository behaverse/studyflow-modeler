import { expect, test } from './e2e';

import { addPluginElement, gotoModeler } from './utils';
import { runAppCommand } from './appCommands';

// `studyflow ui` serves an installed plugin's schema as `installed-plugins.json`; only the CLI removes one, so Settings
// shows it with no switch.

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
  await expect(page.getByTestId('inspector-root')).toContainText('Rig');

  await runAppCommand(page, 'settings');
  const settings = page.getByTestId('settings-view');
  await settings.getByRole('navigation').getByRole('button', { name: 'Advanced' }).click();
  const line = settings.getByTestId('plugin-lab');
  await expect(line).toContainText('A rig the lab drives');
  await expect(line).toContainText('Installed');
  await expect(line.getByRole('switch')).toHaveCount(0);
});
