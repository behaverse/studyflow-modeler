import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { parseStudyflow } from '@runner/studyflow';
import { botForUnity } from '@plugins/behaverse/browser/botConfig';
import { matchResponseOption } from '@plugins/behaverse/browser/llm/bot';
import { readsOf } from '@plugins/behaverse/browser/parser';
import type { BehaverseBotPayload, BehaverseTaskPayload, Manifest } from '@plugins/behaverse/browser/types';
import { getBehaverseTaskPayload, playsBand } from '@plugins/behaverse/browser/unityPayload';
import { runOnUnity, waitForReady } from '@plugins/behaverse/browser/unityRuntime';
import { gameConfig } from '@plugins/behaverse/browser/unitySettings';
import { AWAITING_RESPONSE, READY, TASK_COMPLETED, type UnityInstance, type UnityWindow } from '@plugins/behaverse/browser/unityTopics';
import { validateBehaverseNode } from '@plugins/behaverse/browser/validation';
import { inPage, posted } from '@plugins/behaverse/tests/page';
import type { FlowNode } from '@runner/flow';
import { freshMetamodel } from '@tests/schemas';

/** The `RunCognitiveTask` wire contract, from the runner side. */

async function payloadOf(xml: string): Promise<BehaverseTaskPayload | null> {
  const { flowNodes } = await parseStudyflow(xml, freshMetamodel());
  return getBehaverseTaskPayload(flowNodes.get('TheTask') as FlowNode);
}

/** Parameters data objects, one per YAML text, each wired into `TheTask`. */
function wiredParameters(values: string[]): { objects: string; wires: string } {
  return {
    objects: values.map((text, i) => `<bpmn2:dataObjectReference id="P${i + 1}"><bpmn2:extensionElements><studyflow:parameters><studyflow:values>${text}</studyflow:values></studyflow:parameters></bpmn2:extensionElements></bpmn2:dataObjectReference>`).join('\n'),
    wires: values.map((_, i) => `<bpmn2:dataInputAssociation id="In_P${i + 1}"><bpmn2:sourceRef>P${i + 1}</bpmn2:sourceRef></bpmn2:dataInputAssociation>`).join(''),
  };
}

/** The task, reading the Parameters objects `values` spell. */
function taskXml(...values: string[]): string {
  const { objects, wires } = wiredParameters(values);
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" xmlns:cognitive="https://w3id.org/studyflow/cognitive" id="payload_fixture" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:process id="PayloadFixture" name="Payload fixture">
    <bpmn2:extensionElements>
      <studyflow:study />
    </bpmn2:extensionElements>
    <bpmn2:task id="TheTask" name="The task">
      <bpmn2:extensionElements>
        <behaverse:task instrument="NB" />
      </bpmn2:extensionElements>
      ${wires}
    </bpmn2:task>
    ${objects}
  </bpmn2:process>
</bpmn2:definitions>`;
}

/** A cognitive task whose lower band is `actor`, with a Prompt and its Parameters wired into it. */
function bandsXml(actor: string): string {
  const { objects, wires } = wiredParameters(['Bot: {Speed: 20}']);
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" xmlns:cognitive="https://w3id.org/studyflow/cognitive" xmlns:agentic="https://w3id.org/studyflow/agentic" xmlns:reachy="https://w3id.org/studyflow/reachy" id="bands_fixture" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:collaboration id="Actors">
    <bpmn2:participant id="Screen" name="Screen"><bpmn2:extensionElements><studyflow:actor actorType="hardware" /></bpmn2:extensionElements></bpmn2:participant>
    <bpmn2:participant id="Taker" name="Taker"><bpmn2:extensionElements>${actor}</bpmn2:extensionElements></bpmn2:participant>
  </bpmn2:collaboration>
  <bpmn2:process id="BandsFixture" name="Bands fixture">
    <bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:choreographyTask id="TheTask" name="The task" initiatingParticipantRef="Screen">
      <bpmn2:extensionElements><behaverse:task instrument="NB" timeline="XCIT_NB_01" /></bpmn2:extensionElements>
      <bpmn2:participantRef>Screen</bpmn2:participantRef><bpmn2:participantRef>Taker</bpmn2:participantRef>
      <bpmn2:dataInputAssociation id="In1"><bpmn2:sourceRef>Instructions</bpmn2:sourceRef></bpmn2:dataInputAssociation>
      ${wires}
    </bpmn2:choreographyTask>
    ${objects}
    <bpmn2:dataObjectReference id="Instructions" name="Instructions"><bpmn2:extensionElements><agentic:prompt><agentic:template>Answer Match or NonMatch.</agentic:template></agentic:prompt></bpmn2:extensionElements></bpmn2:dataObjectReference>
  </bpmn2:process>
</bpmn2:definitions>`;
}

/** The task in a human pool, with unnamed message flows to two partners. */
const TWO_PARTNERS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" xmlns:cognitive="https://w3id.org/studyflow/cognitive" id="partners_fixture" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:collaboration id="C">
    <bpmn2:participant id="Lab" name="Lab" processRef="P"><bpmn2:extensionElements><studyflow:actor actorType="human" /></bpmn2:extensionElements></bpmn2:participant>
    <bpmn2:participant id="Claude" name="Claude"><bpmn2:extensionElements><studyflow:actor actorType="llm" implementation="claude://claude-haiku-4-5" /></bpmn2:extensionElements></bpmn2:participant>
    <bpmn2:participant id="Agent" name="Agent"><bpmn2:extensionElements><studyflow:actor actorType="software" implementation="my-agent" /></bpmn2:extensionElements></bpmn2:participant>
    <bpmn2:messageFlow id="M1" sourceRef="TheTask" targetRef="Claude" />
    <bpmn2:messageFlow id="M2" sourceRef="TheTask" targetRef="Agent" />
  </bpmn2:collaboration>
  <bpmn2:process id="P"><bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:choreographyTask id="TheTask" name="The task"><bpmn2:extensionElements><behaverse:task instrument="NB" timeline="XCIT_NB_01" /></bpmn2:extensionElements></bpmn2:choreographyTask>
  </bpmn2:process>
</bpmn2:definitions>`;

const PROMPT = 'Answer Match or NonMatch.';

test('what Unity receives: the payload a task builds, its bot less the keys only the runner reads', async () => {
  // `unityBot`, where it differs, is `botForUnity` of the payload's bot: Unity throws on a field it does not know.
  const CASES: {
    label: string;
    xml: string;
    /** The instrument is the fixture's own NB, and the timeline XCIT_NB_01, unless a row says otherwise. */
    payload?: Omit<BehaverseTaskPayload, 'scene' | 'timeline' | 'metadata'> & { scene?: string; timeline?: string };
    unityBot?: BehaverseBotPayload;
    error?: RegExp;
    /** The task is another plugin's to play, so the page builds nothing for it. */
    none?: true;
  }[] = [
    {
      label: 'a timeline the task names runs the build\'s own, with no GameConfig to send, and a person with no one named takes it',
      xml: taskXml('timeline: XCIT_NB_01\n'),
      payload: { agentType: 'human', configMode: 'builtin' },
    },
    {
      label: 'a timeline the Parameters define runs inline and keeps its definition',
      xml: taskXml('timeline: T1\nBlocks:\n  B1:\n    Name: B1\nTimelines:\n  T1:\n    Name: T1\n    blocks:\n      - name: B1\n'),
      payload: {
        agentType: 'human', configMode: 'inline', timeline: 'T1',
        parameters: { Blocks: { B1: { Name: 'B1' } }, Timelines: { T1: { Name: 'T1', blocks: [{ name: 'B1' }] } } },
      },
    },
    {
      label: 'inline overrides beside a timeline the build ships run inline over it',
      xml: taskXml('timeline: XCIT_NB_01\nBlocks:\n  B1:\n    Name: B1\n'),
      payload: { agentType: 'human', configMode: 'inline', parameters: { Blocks: { B1: { Name: 'B1' } } } },
    },
    {
      // Nothing drawn orders the wires, so the objects merge key by key and a value set twice is refused.
      label: 'two Parameters objects wired into the task merge into one GameConfig',
      xml: taskXml('timeline: XCIT_NB_01\n', 'Blocks:\n  B1:\n    Name: B1\n'),
      payload: { agentType: 'human', configMode: 'inline', parameters: { Blocks: { B1: { Name: 'B1' } } } },
    },
    {
      label: 'a timeline the task names runs, not the first one the Parameters define',
      xml: taskXml('timeline: T2\nTimelines:\n  T1: {Name: T1}\n  T2: {Name: T2}\n'),
      payload: {
        agentType: 'human', configMode: 'inline', timeline: 'T2',
        parameters: { Timelines: { T1: { Name: 'T1' }, T2: { Name: 'T2' } } },
      },
    },
    {
      // `instrument` names an attribute of the task: it runs WO in place of the task's own NB, and never reaches the GameConfig.
      label: 'an instrument the wired Parameters set is the instrument that runs',
      xml: taskXml('instrument: WO\ntimeline: SimonTask\n'),
      payload: { scene: 'WO', agentType: 'human', configMode: 'builtin', timeline: 'SimonTask' },
    },
    {
      label: 'a task naming no timeline has no trials to run, and is refused',
      xml: taskXml('Blocks:\n  B1:\n    Name: B1\n'),
      error: /timeline/,
    },
    {
      // Unity null-merges `parameters` over the build's own, so an empty entry would erase that timeline, not name it.
      label: 'an empty Timelines entry defines nothing, and is refused',
      xml: taskXml('timeline: XCIT_NB_01\nTimelines:\n  XCIT_NB_01:\n'),
      error: /XCIT_NB_01/,
    },
    {
      label: 'a value two wired Parameters objects both set is an error naming both',
      xml: taskXml('Bot:\n  Speed: 20\n', 'Bot:\n  Speed: 5\n'),
      error: /TheTask.*Bot\.Speed.*P1.*P2/,
    },
    {
      label: 'a model on the lower band answers through the runner, with the wired Prompt; Unity waits for an external answer',
      xml: bandsXml('<studyflow:actor actorType="llm" implementation="claude://claude-haiku-4-5" />'),
      payload: {
        agentType: 'bot', configMode: 'builtin',
        bot: { Speed: 20, ResponseSource: 'llm', LLM: { Provider: 'claude', Model: 'claude-haiku-4-5' }, Prompt: PROMPT },
      },
      unityBot: { Speed: 20, ResponseSource: 'external' },
    },
    {
      label: 'a model on the lower band names the model it is, never a default',
      xml: bandsXml('<studyflow:actor actorType="llm" />'),
      error: /implementation/,
    },
    {
      label: 'the build\'s random bot takes the task when the band says so, a software actor whose implementation is behaverse://bot',
      xml: bandsXml('<studyflow:actor actorType="software" implementation="behaverse://bot" />'),
      payload: { agentType: 'bot', configMode: 'builtin', bot: { Speed: 20 } },
    },
    {
      // Its answers come along message flows from its own steps, which only the local runtime carries.
      label: 'a robot on the lower band is refused here, and no one stands in for it',
      xml: bandsXml('<reachy:robot />'),
      error: /local runtime/,
    },
    {
      label: 'a `Bot:` entry naming who answers is refused: the drawing says that',
      xml: taskXml('timeline: XCIT_NB_01\nBot:\n  ResponseSource: external'),
      error: /ResponseSource/,
    },
    {
      label: 'a task naming a release of the Unity build plays on the page',
      xml: taskXml('timeline: XCIT_NB_01\nimplementation: behaverse://assessment-unity@26.10.1'),
      payload: { agentType: 'human', configMode: 'builtin' },
    },
    {
      label: 'a task naming the Godot build is refused: the page plays the Unity one',
      xml: taskXml('timeline: XCIT_NB_01\nimplementation: behaverse://assessment-godot'),
      error: /names the build assessment-godot/,
    },
    {
      label: 'a task\'s `runtime` names its build as `implementation` does',
      xml: taskXml('timeline: XCIT_NB_01\nruntime: unity'),
      payload: { agentType: 'human', configMode: 'builtin' },
    },
    {
      label: 'so `runtime: godot` is refused as the Godot build is',
      xml: taskXml('timeline: XCIT_NB_01\nruntime: godot'),
      error: /names the build assessment-godot/,
    },
    {
      label: 'a task another plugin\'s scheme implements is that plugin\'s, not the page\'s',
      xml: taskXml('timeline: XCIT_NB_01\nimplementation: jspsych://html-keyboard-response@8'),
      none: true,
    },
    {
      label: 'a person on the lower band plays the task, with no bot',
      xml: bandsXml('<studyflow:actor actorType="human" />'),
      payload: { agentType: 'human', configMode: 'builtin' },
    },
    {
      // Nothing says which partner answers, and the file's order is not an answer.
      label: 'unnamed message flows to two partners are an error',
      xml: TWO_PARTNERS_XML,
      error: /Claude.*Agent.*messageRef/,
    },
  ];

  for (const { label, xml, payload, unityBot, error, none } of CASES) {
    if (error) {
      await expect(payloadOf(xml), label).rejects.toThrow(error);
      continue;
    }
    if (none) {
      expect(await payloadOf(xml), label).toBeNull();
      continue;
    }
    const built = await payloadOf(xml);
    expect(built, label).toEqual({ scene: 'NB', timeline: 'XCIT_NB_01', metadata: { studyflowNodeId: 'TheTask' }, ...payload });
    expect(botForUnity(built?.bot), `${label}: the bot Unity gets`).toEqual(unityBot ?? payload?.bot);
  }
});

test('a study writes BDM\'s names for a setting and Unity gets its own, or the task is refused saying why, as in a local run', async () => {
  // The rows test_unity.py holds the local runner to as well.
  const rows: { label: string; instrument: string; outside: boolean; parameters: Record<string, unknown>; config?: unknown; error?: string }[] = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'plugins/behaverse/tests/unity-settings.json'), 'utf8'));
  for (const { label, instrument, outside, parameters, config, error } of rows) {
    const translate = () => gameConfig('TheTask', instrument, 'T', parameters, outside);
    if (error) expect(translate, label).toThrow(error);
    else expect(translate(), label).toEqual(config);
  }
  // The payload carries them translated; `Bot:` holds the build's bot's own fields, left as they are.
  const built = await payloadOf(taskXml('timeline: T\nrun_seed: 7\nBlocks:\n  B:\n    Parameters:\n      stimulus_duration: 1\nBot:\n  StimulusDisplayDuration: 0.3\n'));
  expect(built?.parameters).toEqual({ Blocks: { B: { Parameters: { StimulusDisplayDuration: 1 } } }, Timelines: { T: { Seed: 7 } } });
});

test('the task\'s screen plays a model or the build\'s bot on its band itself, which is what lets a page carry the band, and reads the Prompt wired into the task for a model alone', async () => {
  const CASES: [label: string, actor: string, plays: boolean, reads: string[]][] = [
    ['a model, which the screen asks at each trial, telling it the Prompt', '<studyflow:actor actorType="llm" implementation="claude://claude-haiku-4-5" />', true, ['Instructions']],
    ['the build\'s bot, which plays inside the build', '<studyflow:actor actorType="software" implementation="behaverse://bot" />', true, []],
    ['a person', '<studyflow:actor actorType="human" />', false, []],
    // Its pool answers along message flows, which only a local run carries.
    ['a simulated participant', '<studyflow:actor implementation="simulate://random" />', false, []],
  ];
  for (const [label, actor, plays, reads] of CASES) {
    const { flowNodes } = await parseStudyflow(bandsXml(actor), freshMetamodel());
    const task = flowNodes.get('TheTask') as FlowNode;
    expect(playsBand(task), label).toBe(plays);
    expect(readsOf(task), `${label}: the wired data its screen reads`).toEqual(reads);
  }
});

test('what the page sends Unity and takes back: the task once to each runtime object, a model\'s answer to each trial it awaits, and the end of this task alone; a model whose call fails, or a build that cannot take its answer, fails the task', async () => {
  const fetchBefore = globalThis.fetch;
  const asked: string[] = [];
  let reply = () => new Response(JSON.stringify({ response: 'NonMatch' }));
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).user);
    return reply();
  }) as typeof fetch;
  try {
    await inPage(async (page, frame) => {
      const sent: [string, string, unknown][] = [];
      const unity: UnityInstance = { SendMessage: (object, method, json) => { sent.push([object, method, JSON.parse(String(json))]); } };
      const payload: BehaverseTaskPayload = {
        scene: 'NB', timeline: 'XCIT_NB_01', configMode: 'builtin', agentType: 'bot', metadata: { studyflowNodeId: 'TheTask' },
        bot: { Speed: 20, ResponseSource: 'llm', LLM: { Provider: 'claude', Model: 'claude-haiku-4-5' }, Prompt: PROMPT },
      };
      const done = runOnUnity(unity, payload, () => frame as unknown as UnityWindow);
      // Either object a build may run the task on gets it, its bot less what only the runner reads.
      const task = { ...payload, bot: { Speed: 20, ResponseSource: 'external' } };
      expect(sent).toEqual([['AssessmentRuntime', 'RunCognitiveTask', task], ['GameManager', 'RunCognitiveTask', task]]);
      sent.length = 0;

      // The build says it awaits a trial on every channel it has: an event in its frame and in the page, and a message.
      const awaiting = async (RequestId: string, TrialIndex: number) => {
        const detail = { RequestId, TrialIndex, Stimulus: { Value: 'A' }, ResponseOptions: ['Match', 'NonMatch'], MaxResponseTime: 2 };
        frame.dispatchEvent(new frame.CustomEvent(AWAITING_RESPONSE, { detail }));
        page.dispatchEvent(new page.CustomEvent(AWAITING_RESPONSE, { detail }));
        await posted(page, { type: AWAITING_RESPONSE, detail });
      };
      await awaiting('r1', 0);
      const answer = { RequestId: 'r1', Response: 'NonMatch', ResponseOptionIndex: 1, Agent: { Id: 'claude:claude-haiku-4-5' } };
      await expect.poll(() => sent).toEqual([['AssessmentRuntime', 'InjectResponse', answer], ['GameManager', 'InjectResponse', answer]]);
      expect(asked, 'the model is asked once a trial').toHaveLength(1);
      await awaiting('r2', 1);
      expect(asked[1], 'the next trial\'s prompt has the answered one').toContain('  trial 0: stimulus={"Value":"A"}, response=NonMatch');

      // Another task's end, or another timeline's, is not this one's; once its own has come, a trial the build still
      // awaits is no longer answered.
      await posted(page, { type: TASK_COMPLETED, detail: { TaskId: 'WO', TimelineId: '', IsCompleted: true } });
      await posted(page, { type: TASK_COMPLETED, detail: { TaskId: 'NB', TimelineId: 'XCIT_NB_02', IsCompleted: true } });
      page.dispatchEvent(new page.CustomEvent(TASK_COMPLETED, { detail: { TaskId: 'NB', TimelineId: 'XCIT_NB_01', IsCompleted: true } }));
      expect(await done).toEqual({ TaskId: 'NB', TimelineId: 'XCIT_NB_01', IsCompleted: true });
      await awaiting('r3', 2);
      expect(asked).toHaveLength(2);

      // Neither is a miss: the task ends there, failed, and a trial the build still awaits is no longer answered.
      const refusing: UnityInstance = { SendMessage: (_object, method) => { if (method === 'InjectResponse') throw new Error('the build has quit'); } };
      const FAILURES: { label: string; build: UnityInstance; reply: typeof reply; error: RegExp }[] = [
        {
          label: 'the model\'s call fails',
          build: unity,
          reply: () => new Response('overloaded', { status: 529 }),
          error: /^claude:claude-haiku-4-5 could not answer trial 0: Claude proxy responded 529: overloaded$/,
        },
        { label: 'the build cannot take the answer', build: refusing, reply, error: /^the build has quit$/ },
      ];
      for (const failure of FAILURES) {
        reply = failure.reply;
        asked.length = 0;
        const failed = expect(runOnUnity(failure.build, payload, () => frame as unknown as UnityWindow), failure.label).rejects.toThrow(failure.error);
        await awaiting('f1', 0);
        await failed;
        await awaiting('f2', 1);
        expect(asked, `${failure.label}: the next trial is not answered`).toHaveLength(1);
      }
    });
  } finally {
    globalThis.fetch = fetchBefore;
  }
});

test('the build is ready once its frame has an instance and says so; a build that never does is refused, by name', async () => {
  await inPage(async (page, frame) => {
    const unity: UnityInstance = { SendMessage: () => {} };
    const iframe = { contentWindow: frame } as unknown as HTMLIFrameElement;
    const ready = waitForReady(() => iframe);
    Object.assign(frame, { unityInstance: unity });
    await posted(page, { type: READY });
    expect(await ready).toBe(unity);
    // A build that said so before the page asked is ready at once.
    Object.assign(frame, { studyflowReady: true });
    expect(await waitForReady(() => iframe, 0)).toBe(unity);
    await expect(waitForReady(() => null, 50)).rejects.toThrow(/Behaverse assessment build did not load/);
  });
});

/** The task in a pool, with a trial flowing into it from a model rather than out to one. */
const TRIAL_INTO_TASK_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn2:definitions xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="trial_fixture" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:itemDefinition id="Trial_Item" structureRef="cognitive:Trial" />
  <bpmn2:message id="Trial" itemRef="Trial_Item" />
  <bpmn2:collaboration id="C">
    <bpmn2:participant id="Lab" name="Lab" processRef="P" />
    <bpmn2:participant id="Claude" name="Claude"><bpmn2:extensionElements><studyflow:actor actorType="llm" implementation="claude://claude-haiku-4-5" /></bpmn2:extensionElements></bpmn2:participant>
    <bpmn2:messageFlow id="M_Trial" sourceRef="Claude" targetRef="TheTask" messageRef="Trial" />
  </bpmn2:collaboration>
  <bpmn2:process id="P"><bpmn2:extensionElements><studyflow:study /></bpmn2:extensionElements>
    <bpmn2:task id="TheTask" name="The task"><bpmn2:extensionElements><behaverse:task instrument="NB" timeline="XCIT_NB_01" /></bpmn2:extensionElements></bpmn2:task>
  </bpmn2:process>
</bpmn2:definitions>`;

/** A build shipping NB with one timeline, and WO with none. */
const MANIFEST: Manifest = { version: 1, tasks: [{ id: 'NB', timelines: ['XCIT_NB_01'] }, { id: 'WO', timelines: [] }] };

test('against the build\'s manifest, an instrument or timeline it does not ship, a nested Bot setting, or a trial flowing into the task is refused with the fix', async () => {
  const CASES: [label: string, xml: string, refusal: RegExp | null][] = [
    ['a timeline the build ships runs', taskXml('timeline: XCIT_NB_01\n'), null],
    ['a timeline the wired Parameters define runs', taskXml('timeline: T1\nTimelines:\n  T1: {Name: T1}\n'), null],
    ['a task naming no instrument', taskXml('timeline: XCIT_NB_01\n').replace(' instrument="NB"', ''), /no instrument.*Set instrument/],
    ['an instrument the build does not ship', taskXml('instrument: ZZ\ntimeline: XCIT_NB_01\n'), /no task called 'ZZ'.*one of: NB, WO/],
    ['a timeline the build does not ship', taskXml('timeline: XCIT_NB_99\n'), /'NB' has no timeline called 'XCIT_NB_99'.*one of: XCIT_NB_01, or define it under Timelines/],
    ['a timeline of an instrument the build ships none for', taskXml('instrument: WO\ntimeline: SimonTask\n'), /'WO' has no timeline called 'SimonTask'.*define it under Timelines/],
    ['a Bot that is a list', taskXml('timeline: XCIT_NB_01\nBot: [20]\n'), /Bot.*must be a mapping.*got a list/],
    ['a nested Bot setting', taskXml('timeline: XCIT_NB_01\nBot:\n  Speed: {Fast: 20}\n'), /'Speed' holds a nested mapping.*Move its entries up/],
    ['a trial flowing into the task', TRIAL_INTO_TASK_XML, /M_Trial.*cognitive:Trial the wrong way: trials leave the task/],
  ];
  for (const [label, xml, refusal] of CASES) {
    const { flowNodes } = await parseStudyflow(xml, freshMetamodel());
    const issues = validateBehaverseNode(flowNodes.get('TheTask') as FlowNode, MANIFEST);
    if (!refusal) {
      expect(issues, label).toEqual([]);
      continue;
    }
    expect(issues.map(({ nodeId }) => nodeId), label).toEqual(['TheTask']);
    expect(issues[0].message, label).toMatch(refusal);
  }
});

test('a model\'s reply names an option whole and without case, the quotes and full stops around it aside, as the local runner reads it', () => {
  // [reply, options, the option it names]: the rows the SDK's test_exchange.py holds option_named to as well.
  const rows: [string, string[], string | null][] = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'packages/runtime-local/python/replies.json'), 'utf8'));
  for (const [reply, options, named] of rows) expect(matchResponseOption(reply, options) ?? null, JSON.stringify(reply)).toBe(named);
});
