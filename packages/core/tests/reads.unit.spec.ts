import { expect, test } from '@playwright/test';

import { planOf } from '@core/engine';
import { Graph } from '@core/engine/graph';
import { makesOf, readsOf } from '@core/engine/reads';
import { studyModel } from '@tests/schemas';

const graph = new Graph(planOf(studyModel(`schemas:
  studyflow: https://w3id.org/studyflow/core
  cognitive: https://w3id.org/studyflow/cognitive

S:
  type: Process
  properties: { S_N: { name: n, value: "0" } }
  elements:
    Start: { type: StartEvent }
    Score: { type: DataStoreReference, dataStore: { id: Score_Store, name: score, value: 0 } }
    Table: { type: DataObjectReference, name: table, uri: table.csv }
    Trials: { type: DataObjectReference, name: trials }
    Rows: { type: DataObjectReference, name: rows }
    Load: { type: Task }
    Try:
      type: ServiceTask
      name: "try {score}"
      implementation: python://operator.add
      additionalArguments: { args: ["{n}", n, "{Load.mean}", "{left}"] }
      properties: { Try_Left: { name: left, value: "3" } }
      inputs: { In_Table: { source: $Table, transformation: "table[1..rows]" } }
      outputs:
        Out_Score: { target: $Score }
        Out_Rows: { target: $Rows, transformation: result + trials }
    Arm:
      type: ExclusiveGateway
      default: $To_Rest
      extensions: { cognitive:RandomGateway: { algorithm: block, stratifyBy: "score, trials" } }
    Rest: { type: IntermediateCatchEvent, eventDefinitions: { Rest_Timer: { type: TimerEventDefinition, timeDuration: "PT{n}S" } } }
    Ask: { type: cognitive:Questionnaire, instrument: "{n} items" }
    Each:
      type: SubProcess
      loopCharacteristics:
        type: MultiInstanceLoopCharacteristics
        dataInput: $Trials
        dataOutput: $Rows
        inputDataItem: { id: Each_Trial, name: trial }
        completionCondition: n > 3
      elements: { Inner: { type: Task, additionalArguments: { args: ["{trial}"] } } }
    Knobs: { type: DataObjectReference, extensions: { studyflow:Parameters: { values: "k: 3" } } }
    Other:
      type: AdHocSubProcess
      inputs: { In_Knobs: { source: $Knobs } }
      completionCondition: n > 3
      loopCharacteristics: { type: MultiInstanceLoopCharacteristics, dataInput: $Rows, inputDataItem: { id: Other_Trial, name: trial } }
      elements: { Again: { type: Task, loopCharacteristics: { type: StandardLoopCharacteristics, loopCondition: "reached < 3" } } }
    End: { type: EndEvent }
    F1: { source: $Start, target: $Load }
    F2: { source: $Load, target: $Try, condition: "state._meta.reached.Try < n" }
    F3: { source: $Try, target: $Arm, condition: "left > 0 and state.S.n = Try" }
    To_Rest: { source: $Arm, target: $Rest }
    F4: { source: $Rest, target: $Each }
    F5: { source: $Each, target: $Ask }
    F6: { source: $Ask, target: $Other, condition: "state.Score_Store.total > 0 and state.S != null" }
    F7: { source: $Other, target: $End, condition: k > 2 }
`)));

test('what an element reads is what its edges and its texts name, each value under one key however it is named', () => {
  const N = '["S","n"]';
  const SCORE = '["Score_Store"]';
  const READS: [string, string, Record<string, string>][] = [
    // `n` outside braces is a text, and the step's own property starts again with each visit.
    ['a step', 'Try', { Trials: 'expression', [N]: 'arguments', Load: 'arguments', 'file table.csv': 'edge', Rows: 'arguments' }],
    ['an attribute of a plugin\'s type', 'Ask', { [N]: 'expression' }],
    ['a condition out of a step reads the step\'s own property and result', 'F3', { '["Try","left"]': 'expression', [N]: 'expression', Try: 'expression' }],
    ['a path in the state names no element on its way', 'F2', { '["_meta","reached","Try"]': 'expression', [N]: 'expression' }],
    ['one into a value reads it, and one around it', 'F6', { [N]: 'expression', [SCORE]: 'expression', '["Score_Store","total"]': 'expression', '["S"]': 'expression' }],
    ['the factors of an allocation', 'Arm', { [SCORE]: 'expression', Trials: 'expression' }],
    ['a timer', 'Rest', { [N]: 'expression' }],
    ['a loop over a list', 'Each', { Trials: 'expression', [N]: 'expression' }],
    ['the item of a pass, not what another sub-process names so', 'Inner', { '["Each","trial"]': 'arguments' }],
    ['the rounds of an ad-hoc sub-process', 'Other', { Rows: 'expression', [N]: 'expression', Knobs: 'edge' }],
    ['a condition out of it reads what is wired into it', 'F7', { '["Other","k"]': 'expression' }],
    ['a loop on a condition, and its own count', 'Again', { '["_meta","reached","Again"]': 'expression' }],
    ['nothing', 'Load', {}],
  ];
  for (const [label, id, reads] of READS) {
    expect(Object.fromEntries(readsOf(graph, id).map(({ key, through }) => [key, through])), label).toEqual(reads);
  }
});

test('a step makes its result and what its edges write, a sub-process the list its passes add to', () => {
  const made = (id: string): string[] => makesOf(graph, id).map(({ key }) => key);
  expect(made('Try')).toEqual(['Try', '["Score_Store"]', 'Rows']);
  expect(made('Each')).toEqual(['Rows']);
});
