import fs from 'node:fs';

import { expect, test } from '@tests/e2e';

import { diagramHandoffKey } from '@core/storage';
import { addPaletteElement, exampleText, fileTitle, gotoModeler, openInspectorSection, runBy, runStudyflow, unsavedQuestion } from '@tests/utils';

const CONSENT_DECLINE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="runner-stages-consent" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:process id="Study_1" isExecutable="false">
    <bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:startEvent id="StartEvent_1" name="Consent" studyflow:consentFormUri="/consent.txt">
      <bpmn2:outgoing>F1</bpmn2:outgoing>
    </bpmn2:startEvent>
    <bpmn2:task id="Instr_1" name="Should not appear">
      <bpmn2:incoming>F1</bpmn2:incoming>
      <bpmn2:outgoing>F2</bpmn2:outgoing>
    </bpmn2:task>
    <bpmn2:endEvent id="EndEvent_1">
      <bpmn2:incoming>F2</bpmn2:incoming>
    </bpmn2:endEvent>
    <bpmn2:sequenceFlow id="F1" sourceRef="StartEvent_1" targetRef="Instr_1" />
    <bpmn2:sequenceFlow id="F2" sourceRef="Instr_1" targetRef="EndEvent_1" />
  </bpmn2:process>
</bpmn2:definitions>`;

const UNTYPED_TASK_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="runner-stages-untyped" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:process id="Study_1" isExecutable="false">
    <bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:startEvent id="StartEvent_1" name="Welcome">
      <bpmn2:outgoing>F1</bpmn2:outgoing>
    </bpmn2:startEvent>
    <bpmn2:task id="Untyped_1" name="Plain task">
      <bpmn2:incoming>F1</bpmn2:incoming>
      <bpmn2:outgoing>F2</bpmn2:outgoing>
      <bpmn2:standardLoopCharacteristics loopMaximum="2" />
    </bpmn2:task>
    <bpmn2:endEvent id="EndEvent_1">
      <bpmn2:incoming>F2</bpmn2:incoming>
    </bpmn2:endEvent>
    <bpmn2:sequenceFlow id="F1" sourceRef="StartEvent_1" targetRef="Untyped_1" />
    <bpmn2:sequenceFlow id="F2" sourceRef="Untyped_1" targetRef="EndEvent_1" />
  </bpmn2:process>
</bpmn2:definitions>`;

/** A step named after the study's `task`, which nothing in the study sets, and an end event promising a code it does not hold. */
const REFUSED_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="runner-refusals" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:process id="Study_1" isExecutable="false">
    <bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:property id="P_Task" name="task" />
    <bpmn2:startEvent id="StartEvent_1" name="Welcome">
      <bpmn2:outgoing>F1</bpmn2:outgoing>
    </bpmn2:startEvent>
    <bpmn2:task id="Task_1" name="{task}">
      <bpmn2:incoming>F1</bpmn2:incoming>
      <bpmn2:outgoing>F2</bpmn2:outgoing>
    </bpmn2:task>
    <bpmn2:endEvent id="EndEvent_1" studyflow:completionCodeType="static">
      <bpmn2:incoming>F2</bpmn2:incoming>
    </bpmn2:endEvent>
    <bpmn2:sequenceFlow id="F1" sourceRef="StartEvent_1" targetRef="Task_1" />
    <bpmn2:sequenceFlow id="F2" sourceRef="Task_1" targetRef="EndEvent_1" />
  </bpmn2:process>
</bpmn2:definitions>`;

/** Read has no words but the Parameters', whose text is YAML only once `task` is filled in. */
const MISTAKEN = `id: runner-mistaken
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  properties:
    P_Task: { name: task }
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    Words: { type: studyflow:Parameters, values: "content: {task}, then press Continue" }
    Read:
      type: cognitive:Instruction
      dataInputAssociations: [{ sourceRef: Words }]
    End: { type: EndEvent }
    F1: Start -> Read
    F2: Read -> End
`;

/** Two groups at random. From the seed 42, participant 1 draws the first and participant 2 the second. */
const GROUPS = `id: runner-groups
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    Group: { type: ExclusiveGateway, extensionElements: [{ type: cognitive:RandomGateway }] }
    First: { type: Task, name: First group }
    Second: { type: Task, name: Second group }
    F1: Start -> Group
    F2: Group -> First
    F3: Group -> Second
`;

const PERSON_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="runner-person" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="C">
    <bpmn:participant id="Subject" name="Subject" processRef="S" />
    <bpmn:participant id="Person" name="Your turn" />
    <bpmn:messageFlow id="M_Trial" sourceRef="Ask" targetRef="Person" />
    <bpmn:messageFlow id="M_Answer" sourceRef="Person" targetRef="Ask" />
  </bpmn:collaboration>
  <bpmn:process id="S">
    <bpmn:property id="P_Trial" name="trial" studyflow:value="{&#34;Stimulus&#34;: &#34;a red square&#34;, &#34;ResponseOptions&#34;: [&#34;left&#34;, &#34;right&#34;]}" />
    <bpmn:property id="P_Answer" name="answer" />
    <bpmn:startEvent id="Start" name="Welcome">
      <bpmn:outgoing>F1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Ask" name="Answer the trial">
      <bpmn:incoming>F1</bpmn:incoming>
      <bpmn:outgoing>F2</bpmn:outgoing>
      <bpmn:ioSpecification id="Ask_io">
        <bpmn:dataInput id="Ask_in_trial" name="trial" />
        <bpmn:dataOutput id="Ask_result" name="result" />
        <bpmn:inputSet id="Ask_inputSet">
          <bpmn:dataInputRefs>Ask_in_trial</bpmn:dataInputRefs>
        </bpmn:inputSet>
        <bpmn:outputSet id="Ask_outputSet">
          <bpmn:dataOutputRefs>Ask_result</bpmn:dataOutputRefs>
        </bpmn:outputSet>
      </bpmn:ioSpecification>
      <bpmn:dataInputAssociation id="In_Trial">
        <bpmn:sourceRef>P_Trial</bpmn:sourceRef>
        <bpmn:targetRef>Ask_in_trial</bpmn:targetRef>
      </bpmn:dataInputAssociation>
      <bpmn:dataOutputAssociation id="Out_Answer">
        <bpmn:sourceRef>Ask_result</bpmn:sourceRef>
        <bpmn:targetRef>P_Answer</bpmn:targetRef>
      </bpmn:dataOutputAssociation>
    </bpmn:task>
    <bpmn:endEvent id="End">
      <bpmn:incoming>F2</bpmn:incoming>
    </bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="Start" targetRef="Ask" />
    <bpmn:sequenceFlow id="F2" sourceRef="Ask" targetRef="End" />
  </bpmn:process>
</bpmn:definitions>`;

/** A bound task, then a choreography task in the native canvas form: it carries participantRef into a headless collaboration. */
const NODE_SCREENS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="runner-stages-screens" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:collaboration id="Participants_1">
    <bpmn2:participant id="P_Subject" name="Subject" />
    <bpmn2:participant id="P_Experimenter" name="Experimenter" />
  </bpmn2:collaboration>
  <bpmn2:process id="Study_1" isExecutable="false">
    <bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:startEvent id="StartEvent_1">
      <bpmn2:outgoing>F1</bpmn2:outgoing>
    </bpmn2:startEvent>
    <bpmn2:serviceTask id="Bound_1" name="Median RT" implementation="python://pkg_for_st.do_map@1.2" studyflow:additionalArguments="column: rt&#10;fn: median">
      <bpmn2:incoming>F1</bpmn2:incoming>
      <bpmn2:outgoing>F2</bpmn2:outgoing>
    </bpmn2:serviceTask>
    <bpmn2:choreographyTask id="Choreo_1" name="First decision round" initiatingParticipantRef="P_Experimenter">
      <bpmn2:incoming>F2</bpmn2:incoming>
      <bpmn2:outgoing>F3</bpmn2:outgoing>
      <bpmn2:participantRef>P_Subject</bpmn2:participantRef>
      <bpmn2:participantRef>P_Experimenter</bpmn2:participantRef>
    </bpmn2:choreographyTask>
    <bpmn2:endEvent id="EndEvent_1">
      <bpmn2:incoming>F3</bpmn2:incoming>
    </bpmn2:endEvent>
    <bpmn2:sequenceFlow id="F1" sourceRef="StartEvent_1" targetRef="Bound_1" />
    <bpmn2:sequenceFlow id="F2" sourceRef="Bound_1" targetRef="Choreo_1" />
    <bpmn2:sequenceFlow id="F3" sourceRef="Choreo_1" targetRef="EndEvent_1" />
  </bpmn2:process>
</bpmn2:definitions>`;

/** A questionnaire: a screen its node counts heavy, which debug stands a card in for. */
const HEAVY = `id: runner-debug
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    Mood:
      type: cognitive:Questionnaire
      name: Mood check
      instrument: phq-9
    End: { type: EndEvent }
    F1: Start -> Mood
    F2: Mood -> End
`;

/** A study that starts and goes nowhere: its flows have no end event, which the plan's checks call an error. */
const UNFINISHED = `id: unfinished
schemas:
  studyflow: https://w3id.org/studyflow/core

Study_1:
  type: Process
  extensions:
    studyflow:Study: {}
  elements:
    Start:
      type: StartEvent
    Read:
      type: Task
      name: Read
    Flow_1:
      source: $Start
      target: $Read

layout:
  Start: {bounds: 200 200 36 36}
  Read: {bounds: 300 178 100 80}
  Flow_1: 236,218 300,218
`;

test.describe('Studyflow runtime nodes', () => {
  test('declined consent aborts the run before the first step', async ({ page }) => {
    await page.route('**/consent.txt', (route) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: 'You agree to participate.' }),
    );
    await runStudyflow(page, 'runner-stages-consent', CONSENT_DECLINE_XML);

    await expect(page.getByRole('heading', { name: 'Consent' })).toBeVisible();
    // The consent form the start event links is what the page shows.
    await expect(page.getByText('You agree to participate.')).toBeVisible();

    await page.getByRole('button', { name: /decline/i }).click();

    await expect(page.getByRole('heading', { name: 'Should not appear' })).toBeHidden();
    // The Logs drawer says where the run stands in words.
    await expect(page.getByTestId('runner-where')).toHaveText('Stopped');
    // The consent screen goes with the run, and the page says the study has ended.
    await expect(page.getByRole('alert')).toContainText('The study has ended');
    await expect(page.getByRole('button', { name: /i consent/i })).toHaveCount(0);
    // Nothing was answered, so there is nothing to download first.
    await expect(page.getByRole('alert')).toContainText('You can close this page now.');
    await expect(page.getByRole('button', { name: /download/i })).toHaveCount(0);
  });

  test('a consent form that does not load cannot be agreed to, and a PDF form shows as a document', async ({ page }) => {
    await page.route('**/consent.txt', (route) => route.fulfill({ status: 404 }));
    await runStudyflow(page, 'runner-stages-consent', CONSENT_DECLINE_XML);
    await expect(page.getByRole('alert')).toContainText('The consent form could not be loaded.');
    await expect(page.getByRole('button', { name: /i consent/i })).toBeDisabled();
    await expect(page.getByRole('button', { name: /decline/i })).toBeEnabled();

    // A PDF, whatever type it is served as, is shown in the browser's viewer rather than read out as text.
    await page.unroute('**/consent.txt');
    await page.route('**/consent.txt', (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: '%PDF-1.4\n%%EOF\n' }));
    await page.reload();
    await expect(page.getByTitle('Consent form')).toBeVisible();
    await expect(page.getByText('%PDF')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /i consent/i })).toBeEnabled();
  });

  test('a study the checks refuse, or a link missing a parameter it needs, stops on one screen naming what to fix', async ({ page }) => {
    await runStudyflow(page, 'runner-refusals', REFUSED_XML);
    const invalid = page.getByTestId('runner-invalid');
    // The link is the first thing to fix: the study leaves `task` to it.
    await expect(invalid).toContainText('This study cannot run');
    await expect(invalid.getByRole('listitem')).toHaveText([/^This study expects task to be set.*Add it to the address, e\.g\. &task=/]);
    await expect(page.getByRole('heading', { name: 'Welcome' })).toBeHidden();

    // `runStudyflow` stages the hand-off again on every navigation.
    await page.goto('/run/?diagram=runner-refusals&seed=42&task=NB');
    await expect(invalid).toContainText('This study cannot run');
    await expect(invalid.getByRole('listitem')).toHaveText([/^EndEvent_1: "EndEvent_1" has completionCodeType: static and no completionCode.*type the code in completionCode/]);
    await expect(page.getByRole('heading', { name: 'Welcome' })).toBeHidden();

    // A text that is no YAML as the study writes it comes first, and the step that lost its values is not blamed.
    await runStudyflow(page, 'runner-mistaken', MISTAKEN);
    await page.goto('/run/?diagram=runner-mistaken&task=NB');
    await expect(invalid.getByRole('listitem')).toHaveText([/^Words: "Words" has a YAML mistake on line 1 of its values: ./]);

    // From a seed, each participant's group goes by their number: a link without one would put everybody in the same group.
    // Handed over once, as the modeler does, a study refused is still there for the address that does as told.
    await page.evaluate(
      ({ k, v }) => window.localStorage.setItem(k, v),
      { k: diagramHandoffKey('runner-groups'), v: JSON.stringify({ createdAt: Date.now(), xml: GROUPS }) },
    );
    await page.goto('/run/?diagram=runner-groups&seed=42');
    await expect(invalid.getByRole('listitem')).toHaveText([/^Each participant's group goes by their number, .*&participant=1 .*&participant=2 /]);
    await page.goto('/run/?diagram=runner-groups&seed=42&participant=P001');
    await expect(invalid.getByRole('listitem')).toHaveText([/^This study needs a number for participant, not 'P001'.*\(participant=1\)/]);
    for (const [link, group] of [['seed=42&participant=001', 'First group'], ['seed=42&participant=2', 'Second group'], ['participant=P001', /group/]] as const) {
      await page.goto(`/run/?diagram=runner-groups&${link}`);
      await page.getByRole('button', { name: 'Begin' }).click();
      await expect(page.getByRole('heading', { name: group }), link).toBeVisible();
    }
    // The address of a page that was given no link takes a question mark first.
    await page.goto('/run/');
    await page.getByLabel('Choose a File...').setInputFiles({ name: 'orders.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(exampleText('counterbalanced_order')) });
    await expect(invalid.getByRole('listitem')).toHaveText([/ \?participant=1 .* \?participant=2 /]);
  });

  test('a bound task displays its function call and arguments; a choreography task shows both participants and marks the initiator', async ({ page }) => {
    await runStudyflow(page, 'runner-stages-screens', NODE_SCREENS_XML);

    await page.getByRole('button', { name: /begin/i }).click();

    await expect(page.getByRole('heading', { name: 'Median RT' })).toBeVisible();
    await expect(page.locator('code', { hasText: 'python://pkg_for_st.do_map@1.2' })).toBeVisible();
    await expect(page.getByText('median', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /continue/i }).click();

    await expect(page.getByRole('heading', { name: 'First decision round' })).toBeVisible();
    const participants = page.getByTestId('choreography-participants');
    await expect(participants).toContainText('Subject');
    await expect(participants).toContainText('Experimenter');
    await expect(participants.getByText('initiates')).toHaveCount(1);
    await expect(
      participants.locator('div', { hasText: 'Experimenter' }).getByText('initiates'),
    ).toBeVisible();

    await page.getByRole('button', { name: /continue/i }).click();
    await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
  });

  // `addInitScript` re-seeds on every navigation, including the reload, and would make this pass regardless.
  test('a reload mid-run still finds the diagram, an untyped task is the generic continue step, shown afresh for each pass, and the hand-off is released once the run ends', async ({ page }) => {
    // The node logs from an effect, where a log forced through flushSync made React report an error.
    const errors: string[] = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    const id = 'runner-reload';
    await page.goto('/run/');
    await page.evaluate(
      ({ k, v }) => window.localStorage.setItem(k, v),
      { k: diagramHandoffKey(id), v: JSON.stringify({ createdAt: Date.now(), xml: UNTYPED_TASK_XML }) },
    );

    await page.goto(`/run/?diagram=${id}&seed=42`);
    await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
    await page.getByRole('button', { name: /begin/i }).click();
    await expect(page.getByRole('heading', { name: 'Plain task' })).toBeVisible();
    // The generic step's panel offers nothing but the one button that goes on.
    await expect(page.getByRole('heading', { name: 'Plain task' }).locator('..').getByRole('button')).toHaveCount(1);
    // It repeats twice: the second pass is a screen of its own, which takes its own click.
    for (let pass = 1; pass <= 2; pass += 1) {
      await expect(page.getByRole('heading', { name: 'Plain task' }), `pass ${pass}`).toBeVisible();
      await page.getByRole('button', { name: /continue/i }).click();
    }
    await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
    // With no code and no redirect, the end screen holds its words alone: no empty row under them.
    await expect(page.getByRole('heading', { name: /complete/i }).locator('xpath=../*[not(node())]')).toHaveCount(0);
    expect(errors).toEqual([]);

    const remaining = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      diagramHandoffKey(id),
    );
    expect(remaining).toBeNull();
  });

  test('in debug, a heavy step is a card naming what would run there, and Continue walks on', async ({ page }) => {
    await runStudyflow(page, 'runner-debug', HEAVY);
    await page.goto('/run/?diagram=runner-debug&debug=1');
    await page.getByRole('button', { name: /begin/i }).click();

    await expect(page.getByRole('heading', { name: 'Mood check' })).toBeVisible();
    await expect(page.getByText('would run · questionnaire')).toBeVisible();
    await expect(page.getByText('phq-9', { exact: true })).toBeVisible();
    // The instrument itself is not mounted: no item to answer, nothing to submit.
    await expect(page.getByRole('button', { name: /submit/i })).toHaveCount(0);
    await page.getByRole('button', { name: /continue/i }).click();
    await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
  });

  test('an expired hand-off link says so', async ({ page }) => {
    // Nothing is handed over under this id: the run it named has ended, or the link is stale.
    await page.goto('/run/?diagram=runner-expired');
    const error = page.getByTestId('runner-error');
    await expect(error).toContainText('The study could not start');
    await expect(error).toContainText('This link has expired or was already used.');
  });

  test('the person at the page answers what the study sends their pool, and the record of the run can be taken away', async ({ page }) => {
    await runStudyflow(page, 'runner-person', PERSON_XML);
    await page.getByRole('button', { name: /begin/i }).click();
    // The task that asks has no screen: the trial it sends is the person's screen, its options the answers.
    await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
    await expect(page.getByText('a red square')).toBeVisible();
    await page.getByRole('button', { name: 'right', exact: true }).click();
    await expect(page.getByRole('heading', { name: /complete/i })).toBeVisible();
    await page.getByRole('button', { name: /logs/i }).click();
    // The open drawer has one way to close it.
    await expect(page.getByRole('button', { name: /close/i })).toHaveCount(1);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /download the data/i }).click();
    const events: { event: string; name?: string; value?: unknown }[] = fs.readFileSync(await (await download).path(), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(events.find((event) => event.event === 'wrote' && event.name === 'answer')?.value).toBe('right');
    expect(events.at(-1)?.event).toBe('finished');
  });

  // Only this case covers the button, which claims its tab inside the click: a `window.open` after the async
  // serialization reads as an unprompted pop-up.
  test('Run in the Browser opens the runner in a new tab, and passes no seed of its own; a plan with problems asks first, a study that leaves values to its link is asked for them, and one the runner would refuse opens no tab and says why', async ({ page, context }) => {
    await gotoModeler(page);
    // A blank study's composer offers a first step instead; a shape brings Run.
    await addPaletteElement(page, 'Activities', 'Task', { x: 340, y: 180 });

    const unseededTab = context.waitForEvent('page');
    // Picked from Run's menu once; Run repeats it from then on.
    await runBy(page, 'Run in the Browser');
    const run = page.getByTestId('run');

    const unseeded = await unseededTab;
    await expect(unseeded).toHaveURL(/run\/\?diagram=[^&]+$/);
    await expect(unseeded).toHaveTitle(/studyflow/i);
    // A study that pins no seed runs unseeded: the link adds none.
    await expect(unseeded.getByText('Study_1')).toBeVisible();
    await expect(unseeded.getByText(/^Seed /)).toHaveCount(0);

    // A seed the study pins is the run's, and the link adds none; clearing the selection brings the study to the inspector.
    await page.getByRole('button', { name: 'Clear the selection' }).click();
    const inspector = page.getByTestId('inspector-root');
    await openInspectorSection(page, 'Execution');
    await inspector.getByLabel(/^seed$/i).fill('7');
    await inspector.getByLabel(/^seed$/i).press('Tab');

    const seededTab = context.waitForEvent('page');
    await run.click();

    const seeded = await seededTab;
    await expect(seeded).toHaveURL(/run\/\?diagram=[^&]+$/);
    await expect(seeded.getByText('Seed 7')).toBeVisible();

    // A plan with problems asks first: the card lists them, Cancel runs nothing, and a fix in it reads the checks again.
    await page.getByTestId('open-file-input').setInputFiles({ name: 'unfinished.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(UNFINISHED) });
    const dontSave = unsavedQuestion(page).getByRole('button', { name: 'Don\'t Save' });
    await dontSave.click();
    await expect(page.locator('g[data-element-id="Read"]')).toBeVisible();
    const card = page.getByTestId('run-problems');
    await run.click();
    await expect(card).toContainText('no end event');
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(card).toHaveCount(0);
    await run.click();
    await card.getByRole('button', { name: 'Add End' }).click();
    await expect(card).toContainText('Ready to run');
    const fixedTab = context.waitForEvent('page');
    await card.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(await fixedTab).toHaveURL(/run\/\?diagram=[^&]+$/);

    // A value the study leaves to its link is asked for on the card, and the runner's link carries it.
    const noCode = ' studyflow:completionCodeType="static"';
    await page.getByTestId('open-file-input').setInputFiles({ name: 'asks.bpmn', mimeType: 'application/xml', buffer: Buffer.from(REFUSED_XML.replace(noCode, '')) });
    await dontSave.click();
    await expect(fileTitle(page)).toContainText('asks.bpmn');
    await run.click();
    await expect(card).toContainText('This study asks for a value');
    await expect(card.getByRole('button', { name: 'Run', exact: true })).toBeDisabled();
    await card.getByLabel('task').fill('NB');
    const askedTab = context.waitForEvent('page');
    await card.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(await askedTab).toHaveURL(/run\/\?task=NB&diagram=[^&]+$/);

    // So is the participant's number where the draws go by it, as this example's do.
    await page.getByTestId('open-file-input').setInputFiles({ name: 'orders.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(exampleText('counterbalanced_order')) });
    await expect(fileTitle(page)).toContainText('orders.studyflow.yaml');
    await run.click();
    await card.getByPlaceholder('1, 2, 3...').fill('P001');
    await card.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(card.getByTestId('problem')).toHaveText([/^This study needs a number for participant, not 'P001'/]);
    await card.getByLabel('participant').fill('2');
    const numberedTab = context.waitForEvent('page');
    await card.getByRole('button', { name: 'Run', exact: true }).click();
    const numbered = await numberedTab;
    await expect(numbered).toHaveURL(/run\/\?participant=2&diagram=[^&]+$/);
    await expect(numbered.getByRole('button', { name: 'Begin' })).toBeVisible();

    // The runner itself says whether it would start the study: with the kept value it still refuses this end event, and
    // no tab stays open.
    const tabs = context.pages().length;
    await page.getByTestId('open-file-input').setInputFiles({ name: 'refused.bpmn', mimeType: 'application/xml', buffer: Buffer.from(REFUSED_XML) });
    await expect(fileTitle(page)).toContainText('refused.bpmn');
    await run.click();
    await expect(card.getByLabel('task')).toHaveValue('NB');
    await card.getByRole('button', { name: 'Run Anyway' }).click();
    await expect(card).toContainText('The runner cannot run this study');
    await expect(card.getByTestId('problem')).toHaveText([/completionCodeType: static and no completionCode/]);
    await expect.poll(() => context.pages().length).toBe(tabs);

    // One it would refuse as it stands leaves Run off, saying why; a press lists the reasons with no way on, and asks for no
    // number.
    const off = exampleText('counterbalanced_order').replace('type: EndEvent', '$&\n      studyflow:completionCodeType: static');
    await page.getByTestId('open-file-input').setInputFiles({ name: 'off.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(off) });
    await expect(fileTitle(page)).toContainText('off.studyflow.yaml');
    await expect(run).toHaveAttribute('aria-disabled', 'true');
    await expect(run).toHaveAttribute('title', /The runner cannot run this study\n.*completionCodeType: static and no completionCode/);
    // Off to a reader, and still pressed: that is how it says why.
    await run.click({ force: true });
    await expect(card).toContainText('The runner cannot run this study');
    await expect(card.getByTestId('problem')).toHaveText([/completionCodeType: static and no completionCode/]);
    await expect(card.getByRole('button', { name: /^Run/ })).toHaveCount(0);
    expect(context.pages().length).toBe(tabs);

    // A text that is no YAML turns Run off as well, though the study also waits for a value.
    await page.getByTestId('open-file-input').setInputFiles({ name: 'mistaken.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(MISTAKEN) });
    await expect(run).toHaveAttribute('title', /The runner cannot run this study\n"Words" has a YAML mistake on line 1 of its values/);
  });
});
