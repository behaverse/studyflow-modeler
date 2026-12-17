import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { getAttributesByCategory } from '@modeler/features/inspector/categories';
import { studyModel } from '@tests/schemas';

test('the inspector files what plays a task under Execution, after its instrument and timeline: the runtime and the release, or the implementation they do not say', () => {
  const example = readFileSync('plugins/behaverse/examples/bot_random.studyflow.yaml', 'utf8');
  const CASES: [implementation: string | undefined, shown: string[]][] = [
    [undefined, ['runtime', 'release']],
    ['behaverse://assessment-godot', ['runtime', 'release']],
    ['behaverse://assessment-unity@26.10.1', ['runtime', 'release']],
    ['jspsych://html-keyboard-response@8', ['runtime', 'implementation']],
  ];
  for (const [implementation, shown] of CASES) {
    const model = studyModel(example);
    const task = model.get('Warmup_1Back')!;
    model.setAttribute(task, 'implementation', implementation);
    const execution = getAttributesByCategory(model, task)['Execution'];
    expect(execution.map((attrDef) => attrDef.ns.name), implementation).toEqual(['instrument', 'timeline', ...shown].map((name) => `behaverse:${name}`));
  }
});
