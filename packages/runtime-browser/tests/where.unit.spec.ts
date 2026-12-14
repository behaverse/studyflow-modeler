import { expect, test } from '@playwright/test';

import { whereOf } from '@runner/where';

const step = (name: string | undefined, type = 'bpmn:UserTask', extensionType?: string) => ({ type, extensionType, element: { type, name } });

/** Each row: the run's phase, the screen that is up, then what the Logs drawer says of it. */
const WHERE: [phase: string, job: Parameters<typeof whereOf>[1], says: string][] = [
  ['idle', null, 'Preparing the study'],
  ['loading', null, 'Preparing the study'],
  ['invalid', null, 'Not started'],
  ['running', null, 'Between two steps'],
  ['job:instruction', { type: 'instruction', node: step('Welcome') }, 'At Welcome, on the instruction screen'],
  // A step nobody named goes by its type, its schema's where it has one; a kind of two words is said as two.
  ['job:cognitive-task', { type: 'cognitive-task', node: step('  ', 'bpmn:Task', 'cognitive:CognitiveTask') }, 'At Cognitive Task, on the cognitive task screen'],
  ['job:end', { type: 'end', node: step(undefined, 'bpmn:EndEvent') }, 'At End Event, on the end screen'],
  ['done', null, 'Finished'],
  ['aborted', null, 'Stopped'],
  ['error', null, 'Failed'],
];

test('the Logs drawer says where the run stands in words: the step on screen and the kind of screen, never the phase', () => {
  for (const [phase, job, says] of WHERE) expect(whereOf(phase, job), phase).toBe(says);
});
