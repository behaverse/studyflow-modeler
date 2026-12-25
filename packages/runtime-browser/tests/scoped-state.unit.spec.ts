
import { expect, test } from '@playwright/test';

import { defineNode } from '@runner/nodes/registry';
import { MACHINE, stateOf } from '@core/engine';
import { Aborted, Session } from '@runner/session';
import { parseStudyflow } from '@runner/studyflow';
import type { FlowNode } from '@runner/flow';
import { freshMetamodel } from '@tests/schemas';

/** The walk itself is pinned by core's `engine.unit.spec.ts`. */

// Real node modules are `.tsx` views discovered by a Vite glob; these stand in for them, the walk is under test.
const nothing = () => null;
const NODES = [
  defineNode({
    type: 'start',
    match: { bpmnType: 'bpmn:StartEvent' },
    toJob: (node: FlowNode) => ({ type: 'start', node }),
    Component: nothing,
  }),
  defineNode({
    type: 'end',
    match: { bpmnType: 'bpmn:EndEvent' },
    toJob: (node: FlowNode) => ({ type: 'end', node, completionCodeType: 'none' as const }),
    Component: nothing,
  }),
  defineNode({
    type: 'task',
    match: { fallback: 'task' },
    toJob: (node: FlowNode) => ({ type: 'task', node }),
    Component: nothing,
  }),
  defineNode({
    type: 'message',
    match: { bpmnType: 'bpmn:Participant' },
    toJob: (node: FlowNode) => ({ type: 'message', node, message: null }),
    Component: nothing,
  }),
  defineNode({
    type: 'timer',
    match: { bpmnType: 'bpmn:IntermediateCatchEvent' },
    toJob: (node: FlowNode) => ({ type: 'timer', node }),
    Component: nothing,
  }),
];

const load = (yaml: string) => parseStudyflow(yaml, freshMetamodel());

async function visits(session: Session): Promise<string[]> {
  const visited: string[] = [];
  for await (const job of session.traverse()) visited.push(job.node.id);
  return visited;
}

const HEAD = `id: scoped
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
  expressionLanguage: https://github.com/google/cel-spec
  xmlns:bpmn: http://www.omg.org/spec/BPMN/20100524/MODEL
  xmlns:xsi: http://www.w3.org/2001/XMLSchema-instance
  xmlns:studyflow: https://w3id.org/studyflow/core
`;

/** Study declares `arm`; the battery sub-process declares `failed_trials`. */
const NESTED = `${HEAD}Study:
  type: bpmn:Process
  properties:
    P_Arm:
      name: arm
  flowElements:
    Start:
      type: bpmn:StartEvent
      outgoing: [Flow_A]
    Battery:
      type: bpmn:SubProcess
      incoming: [Flow_A]
      outgoing: [Flow_B]
      properties:
        P_Failed:
          name: failed_trials
      flowElements:
        Trial_Start:
          type: bpmn:StartEvent
          outgoing: [Flow_T]
        Trial:
          type: bpmn:Task
          incoming: [Flow_T]
          outgoing: [Flow_T2]
        Trial_End:
          type: bpmn:EndEvent
          incoming: [Flow_T2]
        Flow_T:
          type: bpmn:SequenceFlow
          sourceRef: Trial_Start
          targetRef: Trial
        Flow_T2:
          type: bpmn:SequenceFlow
          sourceRef: Trial
          targetRef: Trial_End
    End:
      type: bpmn:EndEvent
      incoming: [Flow_B]
    Flow_A:
      type: bpmn:SequenceFlow
      sourceRef: Start
      targetRef: Battery
    Flow_B:
      type: bpmn:SequenceFlow
      sourceRef: Battery
      targetRef: End
`;

test.describe('scoped state', () => {
  test('a read resolves outward, a write lands on the declaring scope, and an undeclared write is kept but reported', async () => {
    const studyflow = await load(NESTED);
    const session = new Session(studyflow, NODES, MACHINE);

    session.setVariable('arm', 'treatment');

    const walk = session.traverse();
    await walk.next(); // Start
    await walk.next(); // Trial, inside the battery scope

    expect(session.getVariables().arm).toBe('treatment');
    session.setVariable('failed_trials', 3);
    expect(session.getVariables().failed_trials).toBe(3);

    expect(session.getUndeclaredVariables()).toEqual([]);

    await walk.next(); // inner end -> scope closes
    await walk.next(); // outer End

    expect(session.getVariables().arm).toBe('treatment');
    expect(session.getVariables().failed_trials).toBeUndefined();

    // A write no scope declares is kept, and reported.
    session.setVariable('end.completionCode', 'ABC123');
    expect(session.getVariables()['end.completionCode']).toBe('ABC123');
    expect(session.getUndeclaredVariables()).toEqual(['end.completionCode']);
  });
});

test('a step refused leaves by its error boundary event when it carries one; else the run stops there', async () => {
  const consent = (boundary: string) => `${HEAD}Study:
  type: bpmn:Process
  flowElements:
    Start: { type: StartEvent }
    Consent: { type: Task }
${boundary}    Play: { type: Task }
    Done: { type: EndEvent }
    F1: Start -> Consent
    F2: Consent -> Play
    F3: Play -> Done
`;
  const said: string[] = [];
  const refusing = async (study: string): Promise<string[]> => {
    const session = new Session(await load(study), NODES, MACHINE, { onDiagnostic: (message) => said.push(message) });
    const shown: string[] = [];
    for await (const job of session.traverse()) {
      shown.push(job.node.id);
      if (job.node.id === 'Consent') session.abort('consent-declined');
    }
    return shown;
  };
  const declined = `    Declined:
      type: BoundaryEvent
      attachedToRef: Consent
      eventDefinitions:
        Err: { type: ErrorEventDefinition }
    Excluded: { type: EndEvent }
    F4: Declined -> Excluded
`;
  expect(await refusing(consent(declined))).toEqual(['Start', 'Consent', 'Excluded']);
  await expect(refusing(consent(''))).rejects.toThrow(Aborted);
  // Caught or not, the refusal is said.
  expect(said).toEqual(['Consent: Aborted: consent-declined', 'Consent: Aborted: consent-declined']);
});

test('a screen whose step a timer ends is dropped: the page is told, and the next job is the timer\'s way on', async () => {
  let expire!: () => void;
  const expired = new Promise<void>((resolve) => { expire = resolve; });
  const session = new Session(await load(`${HEAD}Study:
  type: bpmn:Process
  flowElements:
    Start: { type: StartEvent }
    Slow: { type: Task }
    TooSlow:
      type: BoundaryEvent
      attachedToRef: Slow
      eventDefinitions:
        Timer: { type: TimerEventDefinition, timeDuration: PT0.05S }
    Done: { type: EndEvent }
    TimedOut: { type: EndEvent }
    F1: Start -> Slow
    F2: Slow -> Done
    F3: TooSlow -> TimedOut
`), NODES, MACHINE, { onExpired: () => expire() });
  const shown: string[] = [];
  for await (const job of session.traverse()) {
    shown.push(job.node.id);
    if (job.node.id === 'Slow') await expired; // the participant never finishes it
  }
  expect(shown).toEqual(['Start', 'Slow', 'TimedOut']);
});

test('a timer event is the walk\'s to wait: its screen is told when the wait ends, and the page is told to drop it then', async () => {
  let expire!: () => void;
  const expired = new Promise<void>((resolve) => { expire = resolve; });
  const session = new Session(await load(`${HEAD}Study:
  type: bpmn:Process
  flowElements:
    Start: { type: StartEvent }
    Break:
      type: IntermediateCatchEvent
      eventDefinitions:
        Timer: { type: TimerEventDefinition, timeDuration: PT0.2S }
    End: { type: EndEvent }
    F1: Start -> Break
    F2: Break -> End
`), NODES, MACHINE, { onExpired: () => expire() });
  const shown: string[] = [];
  for await (const job of session.traverse()) {
    shown.push(job.node.id);
    if (job.node.id === 'Break') {
      const left = (job as { until?: number }).until! - Date.now();
      expect([left > 0, left <= 200]).toEqual([true, true]);
      await expired; // the screen has no button
    }
  }
  expect(shown).toEqual(['Start', 'Break', 'End']);
});

test.describe('the state a session keeps', () => {
  /** `Total` is a data store (0), the battery declares `failed`, and the gateway loops until its third visit. */
  const REACH = `${HEAD}Total:
  type: bpmn:DataStore
  name: total
  value: "0"
Study:
  type: bpmn:Process
  flowElements:
    Start:
      type: bpmn:StartEvent
      outgoing: [F_A]
    Battery:
      type: bpmn:SubProcess
      incoming: [F_A]
      outgoing: [F_B]
      properties:
        P_Failed:
          name: failed
          value: "0"
      flowElements:
        T_Start:
          type: bpmn:StartEvent
          outgoing: [F_T]
        Trial:
          type: bpmn:Task
          incoming: [F_T]
          outgoing: [F_T2]
        T_End:
          type: bpmn:EndEvent
          incoming: [F_T2]
        F_T:
          type: bpmn:SequenceFlow
          sourceRef: T_Start
          targetRef: Trial
        F_T2:
          type: bpmn:SequenceFlow
          sourceRef: Trial
          targetRef: T_End
    Gate:
      type: bpmn:ExclusiveGateway
      incoming: [F_B]
      outgoing: [F_Loop, F_Out]
      default: F_Out
    Excluded:
      type: bpmn:EndEvent
      name: Excluded (n={reached})
      incoming: [F_Out]
    F_A:
      type: bpmn:SequenceFlow
      sourceRef: Start
      targetRef: Battery
    F_B:
      type: bpmn:SequenceFlow
      sourceRef: Battery
      targetRef: Gate
    F_Loop:
      type: bpmn:SequenceFlow
      sourceRef: Gate
      targetRef: Battery
      conditionExpression: state._meta.reached.Gate < 3
    F_Out:
      type: bpmn:SequenceFlow
      sourceRef: Gate
      targetRef: Excluded
`;

  test('a session yields each step a node has a screen for, and keeps the state the walk leaves; initial values seed the scopes', async () => {
    const studyflow = await load(REACH);
    const session = new Session(studyflow, NODES, MACHINE);
    expect(session.getVariables().total).toBe(0);

    const visited = await visits(session);

    // The gateway is counted before it decides: reached 1 and 2 loop back, 3 takes the default.
    expect(visited.filter((id) => id === 'Trial')).toHaveLength(3);
    expect(visited[visited.length - 1]).toBe('Excluded');
    expect(session.getState()).toEqual({
      Total: 0,
      Battery: { failed: 0 },
      _meta: {
        reached: {
          Start: 1, F_A: 1, Battery: 3, T_Start: 3, F_T: 3, Trial: 3, F_T2: 3, T_End: 3, F_B: 3,
          Gate: 3, F_Loop: 2, F_Out: 1, Excluded: 1,
        },
      },
    });
    expect(session.getUndeclaredVariables()).toEqual([]);
  });

  test('a deposited state tree seeds the data stores and keeps accumulating its counters', async () => {
    const studyflow = await load(`${REACH}state:\n  _meta: { reached: { Gate: 2 } }\n  Total: 10\n`);
    expect(studyflow.state._meta.reached).toEqual({ Gate: 2 });

    const session = new Session(studyflow, NODES, MACHINE);
    expect(session.getVariables().total).toBe(10);
    const visited = await visits(session);

    // Gate was reached twice before this run, so its first visit here is the third: no loop.
    expect(visited.filter((id) => id === 'Trial')).toHaveLength(1);
    expect(session.getState().Total).toBe(10);
    expect(session.getState()._meta.reached.Gate).toBe(3);
  });
});

test('a person at the page answers what the study sends their pool, and the session keeps the run\'s record', async () => {
  const session = new Session(await load(`${HEAD}C:
  type: Collaboration
  participants:
    Subject: { name: Subject, processRef: S }
    Person: { name: You }
  messageFlows:
    M_Trial: { sourceRef: Ask, targetRef: Person }
    M_Answer: { sourceRef: Person, targetRef: Ask }
S:
  type: Process
  properties:
    P_Trial:
      name: trial
      value: '{"Stimulus": "a red square", "ResponseOptions": ["left", "right"]}'
    P_Answer:
      name: answer
  flowElements:
    Start: { type: StartEvent }
    Ask:
      type: Task
      dataInputAssociations:
        In_Trial: { sourceRef: [P_Trial] }
      dataOutputAssociations:
        Out_Answer: { targetRef: P_Answer }
    End: { type: EndEvent }
    F1: Start -> Ask
    F2: Ask -> End
`), NODES, MACHINE);
  const shown: string[] = [];
  for await (const job of session.traverse()) {
    const { message } = job as { message?: { content: unknown } };
    shown.push(message ? `${job.node.id}: ${JSON.stringify(message.content)}` : job.node.id);
    // The asking task has no screen: the walk sends its trial, and the answer comes back.
    if (message) session.answer('left');
  }
  expect(shown).toEqual(['Start', 'Person: {"P_Trial":{"Stimulus":"a red square","ResponseOptions":["left","right"]}}', 'End']);
  expect(session.getState().S.answer).toBe('left');
  // The record a local run keeps, and the state read off it.
  expect(session.getRecord().map((event) => event.event)).toContain('answered');
  expect(stateOf(session.getRecord())).toEqual(session.getState());
});

/** `Kept` and `Asked` each have a variable of the study's to themselves. `Before` and `After` publish one name, `Twice`
 * answers on each pass, `Inside` writes to its sub-process, and nothing takes the reply to `Unheard` or the result of
 * `Loose`. `Measured` keeps the length of its result alone, the formula of `Failed` is no FEEL, and `Cut` is refused once,
 * then done. */
const LEFT_OUT = `${HEAD}Trials: { type: DataStore, name: trials }
C:
  type: Collaboration
  participants:
    Subject: { name: Subject, processRef: S }
    Person: { name: You }
  messageFlows:
    M1: { sourceRef: Asked, targetRef: Person }
    M2: { sourceRef: Person, targetRef: Asked }
    M3: { sourceRef: Unheard, targetRef: Person }
    M4: { sourceRef: Person, targetRef: Unheard }
S:
  type: Process
  properties:
    P_Own: { name: own, value: 0 }
    P_Length: { name: length }
    P_Reply: { name: reply }
    P_Measure: { name: measure }
    P_Cut: { name: cut }
  flowElements:
    Start: { type: StartEvent }
    Kept: { type: Task, dataOutputAssociations: { O1: { targetRef: P_Own }, O6: { targetRef: P_Length, transformation: string length(result) } } }
    Before: { type: Task }
    After: { type: Task }
    Twice:
      type: Task
      loopCharacteristics: { type: StandardLoopCharacteristics, loopMaximum: 2 }
      dataOutputAssociations: { O2: { targetRef: Trials_Ref } }
    Trials_Ref: { type: DataStoreReference, dataStoreRef: Trials }
    Part:
      type: SubProcess
      properties:
        P_Inner: { name: inner, value: 0 }
      flowElements:
        Part_Start: { type: StartEvent }
        Inside: { type: Task, dataOutputAssociations: { O3: { targetRef: P_Inner } } }
        Part_End: { type: EndEvent }
        G1: Part_Start -> Inside
        G2: Inside -> Part_End
    Asked: { type: Task, dataOutputAssociations: { O4: { targetRef: P_Reply } } }
    Unheard: { type: Task }
    Loose: { type: Task }
    Measured: { type: Task, dataOutputAssociations: { O7: { targetRef: P_Measure, transformation: string length(result) } } }
    Failed: { type: Task, dataOutputAssociations: { O8: { targetRef: P_Measure, transformation: size(result) } } }
    Caught: { type: BoundaryEvent, attachedToRef: Failed, eventDefinitions: { Err1: { type: ErrorEventDefinition } } }
    Cut: { type: Task, dataOutputAssociations: { O5: { targetRef: P_Cut } } }
    Stopped: { type: BoundaryEvent, attachedToRef: Cut, eventDefinitions: { Err: { type: ErrorEventDefinition } } }
    End: { type: EndEvent }
    F1: Start -> Kept
    F2: Kept -> Before
    F3: Before -> After
    F4: After -> Twice
    F5: Twice -> Part
    F6: Part -> Asked
    F7: Asked -> Unheard
    F8: Unheard -> Loose
    F9: Loose -> Measured
    F10: Measured -> Failed
    F11: Failed -> Cut
    F12: Caught -> Cut
    F13: Cut -> End
    F14: Stopped -> Cut
`;

test('a session names the steps whose answers its variables leave out; a value the study or the link sets is no answer', async () => {
  const session = new Session(await load(LEFT_OUT), NODES, MACHINE, { variables: { own: 1 } });
  let tries = 0;
  for await (const { type, node: { id } } of session.traverse()) {
    // A step's trials are in the record as they are done, before its answer.
    if (type === 'task') session.record(id, { trial: 1 });
    // As a questionnaire does, under a name no scope declares.
    if (id === 'Before' || id === 'After') session.setVariable('diary', id);
    else if (id === 'Cut' && (tries += 1) === 1) session.abort('its time ran out');
    else if (type === 'task' || type === 'message') session.answer(id);
  }
  expect(session.getVariables()).toEqual({ own: 'Kept', length: 4, diary: 'After', trials: 'Twice', reply: 'Person', measure: 8, cut: 'Cut' });
  expect(session.getLeftOut()).toEqual(['Before', 'Twice', 'Inside', 'Unheard', 'Loose', 'Measured', 'Failed', 'Cut']);
});

test('the steps of parallel paths take turns on screen, and the join waits for both', async () => {
  const session = new Session(await load(`${HEAD}Study:
  type: bpmn:Process
  flowElements:
    Start: { type: StartEvent }
    Split: { type: ParallelGateway }
    Left: { type: Task }
    Right: { type: Task }
    Join: { type: ParallelGateway }
    After: { type: Task }
    End: { type: EndEvent }
    F1: Start -> Split
    F2: Split -> Left
    F3: Split -> Right
    F4: Left -> Join
    F5: Right -> Join
    F6: Join -> After
    F7: After -> End
`), NODES, MACHINE);
  expect(await visits(session)).toEqual(['Start', 'Left', 'Right', 'After', 'End']);
});
