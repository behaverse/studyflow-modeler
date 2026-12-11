import { expect, test } from '@playwright/test';

import { collectChecklistGroups } from '@modeler/features/checklist/groups';
import { loadYaml } from '../packages/canvas/tests/canvasHarness';

/** A sub-process whose name cites the last run's state (docs/reference.qmd, "Placeholders"), carrying a checklist. */
const YAML = `id: Defs_Checklist
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_Checklist:
  type: Process
  extensionElements:
    - type: studyflow:Study
  flowElements:
    Battery:
      type: SubProcess
      name: Battery (n={reached})
      checklist: |-
        - [x] consent
        - [ ] debrief
      bounds: 100 100 200 160
`;

/** A task nobody named, carrying a checklist too. */
const UNNAMED = `    Task_1:
      type: Task
      checklist: |-
        - [ ] pilot
      bounds: 400 100 100 80
`;

const REACHED = `state:
  _meta:
    reached:
      Battery: 3
`;

test("a checklist group heading shows the last run's state where its name cites it, and 0 where no run reached it", () => {
  for (const [yaml, expected] of [[YAML + REACHED, 'Battery (n=3)'], [YAML, 'Battery (n=0)']] as const) {
    const { study } = loadYaml(yaml).canvas;
    const groups = collectChecklistGroups({ study } as any);
    expect(groups.map((g) => g.label), expected).toEqual([expected]);
    // The model keeps the placeholder; only the view resolves it.
    expect(study.get('Battery')?.name).toContain('{reached}');
  }
});

test('a checklist group is headed by what its element is called: its name with its type beside it, else its type alone, never its id', () => {
  const { study } = loadYaml(YAML + UNNAMED).canvas;
  const groups = collectChecklistGroups({ study } as any);
  expect(groups.map(({ label, type }) => [label, type])).toEqual([['Battery (n=0)', 'Sub Process'], ['Task', undefined]]);
});
