import { expect, test } from '@playwright/test';

import { Study } from '@canvas/index.ts';
import { isElement, type Element } from '@core/model/index';
import type { Editor } from '@modeler/app/editor/port';
import { runUpdateDataBinding, runUpdateTransformation } from '@modeler/features/inspector/commands';
import { getBindableData, getInferredDataNeighbors } from '@modeler/features/inspector/dataNeighbors';
import { freshMetamodel } from './schemas';

/**
 * A data association as the inspector writes it: bound to data from the picker, its transformation
 * set by the binding field on every keystroke, or by the expression field on blur.
 */

/** A step with one input association, in a study that declares one property and holds `DataOutput_rate` elsewhere. */
async function build() {
  const study = await Study.open(`id: Defs
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  properties:
    rate: { name: rate }
  flowElements:
    Step:
      type: Task
      dataInputAssociations:
        In: {}
    DataOutput_rate: { type: Task }
`, { metamodel: freshMetamodel() });
  return { study, editor: { study } as unknown as Editor, task: () => study.element('Step')!, association: () => study.element('In')! };
}

const body = (association: Element): unknown => (isElement(association.transformation) ? association.transformation.body : association.transformation);

const associations = (task: Element, list: string): Element[] => ((task[list] as unknown[] | undefined) ?? []).filter(isElement);

test('the binding field keeps what is typed, spaces included, and an empty one removes the transformation', async () => {
  const { task, association, editor } = await build();
  const type = (value: string) => runUpdateDataBinding(editor, {
    type: 'UpdateDataBinding', element: task(), action: 'set-binding', direction: 'input', associationId: 'In', value,
  });

  type('not ');
  expect(body(association()), 'a keystroke at a time: the space just typed stays').toBe('not ');
  type('not done');
  expect(body(association())).toBe('not done');
  type('');
  expect(association().transformation).toBeUndefined();
});

test('the expression field, committed on blur, trims', async () => {
  const { association, editor } = await build();
  runUpdateTransformation(editor, { type: 'UpdateTransformation', element: association(), field: 'body', value: '  a + b \n' });
  expect(body(association())).toBe('a + b');
  runUpdateTransformation(editor, { type: 'UpdateTransformation', element: association(), field: 'body', value: '   ' });
  expect(association().transformation).toBeUndefined();
});

test('a bound property\'s association is named for its direction and the property, clear of the ids taken', async () => {
  const { task, editor } = await build();
  const bind = (direction: 'input' | 'output') => runUpdateDataBinding(editor, {
    type: 'UpdateDataBinding', element: task(), action: 'bind', direction, dataId: 'rate',
  });

  bind('input');
  bind('input');
  bind('output');
  const inputs = associations(task(), 'dataInputAssociations');
  const outputs = associations(task(), 'dataOutputAssociations');
  expect(inputs.map((a) => a.id), 'the step\'s own ids').toEqual(['In', 'DataInput_rate', 'DataInput_rate_2']);
  expect(outputs.map((a) => a.id), 'an id held elsewhere in the document').toEqual(['DataOutput_rate_2']);
  expect(inputs[1].sourceRef).toEqual(['rate']);
  expect(outputs[0].targetRef).toBe('rate');
});

for (const direction of ['input', 'output'] as const) {
  test(`a step nothing is connected to picks its ${direction}s from the data drawn around it and the study's data stores`, async () => {
    const study = await Study.open(`id: Defs
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Score: { type: ServiceTask }
    Rubric: { type: DataObjectReference, name: rubric }
    Shown: { type: DataStoreReference, dataStoreRef: Scores }
    Round:
      type: SubProcess
      flowElements:
        Inner: { type: DataObjectReference, name: inner }
Scores: { type: DataStore, name: scores }
Excluded: { type: DataStore, name: excluded }
`, { metamodel: freshMetamodel() });
    const list = `${direction}s` as const;
    const offered = () => getBindableData(study, study.element('Score')!, list).map(({ label }) => label);
    const bound = () => getInferredDataNeighbors(study.model, study.element('Score')!, list);
    const send = (command: { action: 'bind'; dataId: string } | { action: 'unbind'; associationId: string }) =>
      runUpdateDataBinding({ study } as unknown as Editor, { type: 'UpdateDataBinding', element: study.element('Score')!, direction, ...command });
    const pick = (label: string) => send({ action: 'bind', dataId: getBindableData(study, study.element('Score')!, list).find((data) => data.label === label)!.id });

    expect(offered(), 'a store once, by the reference that shows it; nothing from inside a sibling').toEqual(['rubric', 'scores', 'excluded']);

    for (const label of ['rubric', 'scores', 'excluded']) pick(label);
    expect(bound().map(({ name }) => name)).toEqual(['rubric', 'scores', 'excluded']);
    expect(bound().map(({ associationId }) => study.get(associationId!)?.kind), 'each is drawn').toEqual(['edge', 'edge', 'edge']);
    expect(offered()).toEqual([]);

    // A step reaches a store only through a reference, so one the canvas showed nowhere is drawn with its line, as one edit.
    const drawn = bound()[2].at;
    expect(study.element(drawn)).toMatchObject({ type: 'bpmn:DataStoreReference', dataStoreRef: 'Excluded' });
    study.undo();
    expect([study.element(drawn), offered()]).toEqual([undefined, ['excluded']]);
    pick('excluded');

    const line = bound()[2].associationId!;
    send({ action: 'unbind', associationId: line });
    expect(study.get(line), 'unbound, its line goes').toBeUndefined();
    expect(offered(), 'and its data is offered again').toEqual(['excluded']);

    // Its reference removed from the canvas too, the store is drawn afresh.
    study.remove({ ids: [bound()[1].at, ...study.list({ type: 'bpmn:DataStoreReference' }).map(({ id }) => id).filter((id) => id !== 'Shown')] });
    pick('excluded');
    expect(bound().map(({ name }) => name)).toEqual(['rubric', 'excluded']);
  });
}
