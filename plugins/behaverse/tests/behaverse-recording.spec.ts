import fs from 'node:fs';

import { expect, test } from '@tests/e2e';

import { storageKey } from '@core/storage';
import { DATA_SERVER_URL } from '@plugins/behaverse/browser/dataServer';
import { runStudyflow } from '@tests/utils';

const STUDY = `id: behaverse-recording
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  publishedName: pilot-study
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    End: { type: EndEvent }
    F1: Start -> End
`;

test('the last screen of a run saved to the server asks to keep the page open meanwhile, offers the answers when that takes long, and lets go once the server has them', async ({ page }) => {
  let take = (): void => undefined;
  const taken = new Promise<void>((resolve) => { take = resolve; });
  await page.route(`${DATA_SERVER_URL}/**`, async (route) => {
    // The server is slow to take the run's end.
    if (route.request().method() === 'PATCH') await taken;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ _id: 's1' }) });
  });
  await page.addInitScript((key) => localStorage.setItem(key, '1'), storageKey('record-events'));
  await page.clock.install();
  await runStudyflow(page, 'behaverse-recording', STUDY);
  await page.getByRole('button', { name: 'Begin' }).click();

  const said = page.getByRole('status');
  const offer = page.getByRole('button', { name: /download/i });
  await expect(said).toContainText('Saving your responses. Please keep this page open.');
  await expect(offer).toHaveCount(0);
  await page.clock.fastForward(10_000);
  await expect(offer).toHaveText('Download Your Responses');
  take();
  await expect(said).toContainText('You can close this page now.');
  await expect(offer).toHaveCount(0);
});

/** Two tasks, the second of which stops the run before its end. */
const TASKS = `id: behaverse-trials
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    Practice: { type: behaverse:Task, instrument: NB, timeline: Whole }
    Main: { type: behaverse:Task, instrument: NB, timeline: Stopped }
    End: { type: EndEvent }
    F1: Start -> Practice
    F2: Practice -> Main
    F3: Main -> End
`;

/** A build that records two trials of a task at once, then says how the task ended. */
const BUILD = `<script>
  const post = (topic, detail) => parent.postMessage({ type: 'studyflow:' + topic, detail }, '*');
  window.unityInstance = { SendMessage(object, method, json) {
    if (object !== 'AssessmentRuntime' || method !== 'RunCognitiveTask') return;
    const { scene, timeline } = JSON.parse(json);
    for (const id of [1, 2]) post('Event', { timeline, trialContext: { trial: { id } } });
    post('TaskCompleted', { TaskId: scene, TimelineId: timeline, IsCompleted: timeline === 'Whole' });
  } };
  window.studyflowReady = true;
</script>`;

test('the file a participant downloads holds every record the build made of its trials, those of a task stopped before its end too; a study of such a task alone still offers it', async ({ page }) => {
  await page.route('**/run/assessment-unity/**', (route) => (route.request().url().includes('/index.html')
    ? route.fulfill({ contentType: 'text/html', body: BUILD })
    : route.fulfill({ status: 404 })));
  await runStudyflow(page, 'behaverse-trials', TASKS);
  await page.getByRole('button', { name: 'Begin' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Your Responses' }).click();
  const lines: Record<string, unknown>[] = fs.readFileSync(await (await download).path(), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const trial = (timeline: string, id: number) => ({ timeline, trialContext: { trial: { id } } });
  expect(lines.filter(({ event }) => event === 'recorded').map(({ id, record }) => [id, record])).toEqual([
    ['Practice', trial('Whole', 1)], ['Practice', trial('Whole', 2)], ['Main', trial('Stopped', 1)], ['Main', trial('Stopped', 2)],
  ]);

  await runStudyflow(page, 'behaverse-alone', `id: behaverse-alone
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Main: { type: behaverse:Task, instrument: NB, timeline: Stopped }
    End: { type: EndEvent }
    F1: Main -> End
`);
  await expect(page.getByRole('alert')).toContainText('The study has ended');
  await expect(page.getByRole('button', { name: 'Download Your Responses' })).toBeVisible();
});
