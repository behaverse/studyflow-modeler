import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@tests/e2e';

import { studyToXml } from '@core/document';
import { runStudyflow, textContrast } from '@tests/utils';

/** Two steps of the same two trials: nothing takes the result of `Timed`, whose time runs out. */
const STUDY = `id: jspsych_run
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  name: Two jsPsych steps
  properties:
    P_Trials:
      name: trials
  flowElements:
    Start:
      type: StartEvent
      name: Welcome
    Settings:
      type: DataObjectReference
      extensionElements:
        - type: studyflow:Parameters
          values:
            choices: [f]
            trial_duration: 5400000
            timeline_variables:
              - stimulus: <p>Press F</p>
              - stimulus: <p>Press F again</p>
    Saved:
      type: UserTask
      implementation: jspsych://html-keyboard-response@8
      dataInputAssociations:
        In_Saved: { sourceRef: [Settings] }
      dataOutputAssociations:
        Out_Trials: { targetRef: P_Trials }
    Timed:
      type: UserTask
      implementation: jspsych://html-keyboard-response@8
      dataInputAssociations:
        In_Timed: { sourceRef: [Settings] }
    Late:
      type: BoundaryEvent
      attachedToRef: Timed
      eventDefinitions:
        Timer: { type: TimerEventDefinition, timeDuration: PT1H }
    Done:
      type: EndEvent
    F1: Start -> Saved
    F2: Saved -> Timed
    F3: Timed -> Done
    F4: Late -> Done
`;

/** unpkg's files, served from node_modules: the test reads no network. */
const MODULES = path.join(process.cwd(), 'node_modules');
const LOCAL: [RegExp, string][] = [
  [/\/jspsych@8\/dist\/index\.browser\.min\.js$/, 'jspsych/dist/index.browser.min.js'],
  [/\/jspsych@8\/css\/jspsych\.css$/, 'jspsych/css/jspsych.css'],
  [/\/@jspsych\/plugin-html-keyboard-response@2\/dist\/index\.browser\.min\.js$/, '@jspsych/plugin-html-keyboard-response/dist/index.browser.min.js'],
];

test('a jspsych:// step plays its plugin with the Parameters wired into it, and its trials\' data are its result; each is in the record as its trial ends, with no data output and in a step cut off too', async ({ page }) => {
  await page.route('https://unpkg.com/**', (route) => {
    const file = LOCAL.find(([pattern]) => pattern.test(route.request().url()))?.[1];
    return file ? route.fulfill({ path: path.join(MODULES, file) }) : route.abort();
  });
  const { studyModel } = await import('@tests/schemas');
  await page.clock.install();
  await runStudyflow(page, 'jspsych-run', await studyToXml(studyModel(STUDY)));

  const first = page.getByText('Press F', { exact: true });
  const second = page.getByText('Press F again', { exact: true });
  await page.getByRole('button', { name: /begin/i }).click();
  await expect(first).toBeVisible();
  // jsPsych sets its trial in the page's ink, which the stage under it must not swallow.
  expect(await textContrast(first)).toBeGreaterThan(4.5);
  for (const trial of [first, second, first]) {
    await expect(trial).toBeVisible();
    await page.keyboard.press('f');
  }
  await expect(second).toBeVisible();
  await page.clock.fastForward('01:00:00');
  await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
  // Without its screen, jsPsych still ends the second trial by its duration: the step was over by then.
  await page.clock.fastForward('01:00:00');

  await page.getByRole('button', { name: /logs/i }).click();
  // Its Parameters are bound before the walk and its result is written along its data output, so neither is warned of.
  await expect(page.getByText(/reads or writes data/)).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /download the data/i }).click();
  const events: { event: string; id?: string; name?: string; value?: unknown; record?: unknown }[] = fs.readFileSync(await (await download).path(), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const result = events.find((event) => event.event === 'wrote' && event.name === 'trials')?.value;
  expect(result).toMatchObject([{ response: 'f', stimulus: '<p>Press F</p>' }, { response: 'f', stimulus: '<p>Press F again</p>' }]);
  const recorded = (step: string) => events.filter((event) => event.event === 'recorded' && event.id === step).map(({ record }) => record);
  expect(recorded('Timed')).toMatchObject([{ response: 'f', stimulus: '<p>Press F</p>' }]);
  expect(recorded('Saved')).toEqual(result);
});
