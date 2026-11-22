import { expect, test } from '@tests/e2e';

import { runStudyflow } from '@tests/utils';

/** The cognitive skill's screens in the browser runtime (browser/). */

const NO_UNITY_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="http://behaverse.org/schemas/studyflow/v1" xmlns:cognitive="http://behaverse.org/schemas/studyflow/cognitive" id="runner-stages-no-unity" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:process id="Study_1" isExecutable="false">
    <bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:startEvent id="StartEvent_1" name="Welcome">
      <bpmn2:outgoing>F1</bpmn2:outgoing>
    </bpmn2:startEvent>
    <bpmn2:task id="Instr_1" name="Instructions">
      <bpmn2:extensionElements><cognitive:instruction content="Read this carefully." /></bpmn2:extensionElements>
      <bpmn2:incoming>F1</bpmn2:incoming>
      <bpmn2:outgoing>F2</bpmn2:outgoing>
    </bpmn2:task>
    <bpmn2:task id="Quest_1" name="PHQ-9">
      <bpmn2:extensionElements><cognitive:questionnaire instrument="phq-9" /></bpmn2:extensionElements>
      <bpmn2:incoming>F2</bpmn2:incoming>
      <bpmn2:outgoing>F3</bpmn2:outgoing>
    </bpmn2:task>
    <bpmn2:endEvent id="EndEvent_1">
      <bpmn2:incoming>F3</bpmn2:incoming>
    </bpmn2:endEvent>
    <bpmn2:sequenceFlow id="F1" sourceRef="StartEvent_1" targetRef="Instr_1" />
    <bpmn2:sequenceFlow id="F2" sourceRef="Instr_1" targetRef="Quest_1" />
    <bpmn2:sequenceFlow id="F3" sourceRef="Quest_1" targetRef="EndEvent_1" />
  </bpmn2:process>
</bpmn2:definitions>`;

test('an instruction and a questionnaire are screens of their own, and a study with no Behaverse task fetches no Unity build', async ({ page }) => {
  let manifestFetched = false;
  page.on('request', (req) => {
    if (req.url().includes('/assessment-unity/StreamingAssets/Studyflow/manifest.json')) {
      manifestFetched = true;
    }
  });

  await runStudyflow(page, 'runner-stages-no-unity', NO_UNITY_XML);

  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.getByRole('button', { name: /begin/i }).click();

  await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible();
  await expect(page.getByText('Read this carefully.')).toBeVisible();
  await page.getByRole('button', { name: /continue/i }).click();

  await expect(page.getByRole('heading', { name: /PHQ-9/ })).toBeVisible();
  // An option's radio is hidden behind its label, so the label shows where the keyboard's focus is.
  await page.keyboard.press('Tab');
  await expect(page.locator('label:has(input:focus-visible)')).not.toHaveCSS('box-shadow', 'none');
  const submit = page.getByRole('button', { name: /submit/i });
  await expect(submit).toBeDisabled();
  for (let i = 1; i <= 9; i += 1) {
    // The radios are sr-only (styling lives on the wrapping <label>), so .check() needs force to reach them.
    await page.locator(`input[name="phq9_${i}"][value="1"]`).check({ force: true });
  }
  await expect(submit).toBeEnabled();
  await submit.click();

  await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
  expect(manifestFetched).toBe(false);
});

/** A questionnaire whose instrument the runner has no item set for. */
const FREE_TEXT = `id: runner-free-text
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    Diary:
      type: cognitive:Questionnaire
      name: Sleep diary
      instrument: sleep-diary
    End: { type: EndEvent }
    F1: Start -> Diary
    F2: Diary -> End
`;

test('an instrument with no item set takes a free-text answer', async ({ page }) => {
  await runStudyflow(page, 'runner-free-text', FREE_TEXT);
  await page.getByRole('button', { name: /begin/i }).click();

  await expect(page.getByRole('heading', { name: 'Sleep diary' })).toBeVisible();
  await expect(page.getByText('Please respond in your own words.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Please respond in your own words.' }).fill('I slept well.');
  await page.getByRole('button', { name: /continue/i }).click();

  await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
  await page.getByRole('button', { name: /logs/i }).click();
  await expect(page.getByText("Responded 'sleep-diary' in free text (13 chars)")).toBeVisible();
});

/** A rest the walk waits two seconds on, eyes closed. */
const REST = `id: runner-rest
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    Baseline:
      type: cognitive:Rest
      name: Resting baseline
      eyes: closed
      eventDefinitions:
        Baseline_Timer: { type: TimerEventDefinition, timeDuration: PT2S }
    End: { type: EndEvent }
    F1: Start -> Baseline
    F2: Baseline -> End
`;

test('a rest says how to rest while the time left counts down, and the run goes on by itself when it is up, with a tone for eyes kept closed', async ({ page }) => {
  // The page's audio, counted rather than heard: each tone started.
  await page.addInitScript(() => {
    const tones = { started: 0 };
    const node = { connect: (next: unknown) => next, frequency: { value: 0 }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } };
    Object.assign(window, {
      tones,
      AudioContext: class {
        currentTime = 0;
        destination = {};
        createGain() { return node; }
        createOscillator() { return { ...node, start: () => { tones.started += 1; }, stop() {}, onended: null }; }
        close() { return Promise.resolve(); }
      },
    });
  });
  await runStudyflow(page, 'runner-rest', REST);
  await page.getByRole('button', { name: /begin/i }).click();

  await expect(page.getByRole('heading', { name: 'Resting baseline' })).toBeVisible();
  await expect(page.getByText('Close your eyes and rest.')).toBeVisible();
  const left = page.getByRole('timer', { name: 'Time left' });
  await expect(left).toHaveText('0:02');
  await expect(left).toHaveText('0:01');
  expect(await page.evaluate(() => (window as unknown as { tones: { started: number } }).tones.started)).toBe(0);
  // Nothing to press: the walk keeps the time, and a tone tells closed eyes it is up.
  await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { tones: { started: number } }).tones.started)).toBe(1);
});
