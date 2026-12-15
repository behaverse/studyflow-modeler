import { expect, test } from '@playwright/test';

import { fakeExportModel, wrapperElement } from './exporterFixture';
import { freshMetamodel } from './schemas';

test('building the export model leaves the catalog as it was', () => {
  // The wrapper's attributes join the element's, never the catalog's list for the BPMN type: there a later write of
  // `platform` would land on the task.
  const metamodel = freshMetamodel();
  const before = [...metamodel.catalog.instanceAttributesOf('bpmn:Task')];
  const model = fakeExportModel([wrapperElement('bpmn:Task', 'cognitive:CognitiveTask', { id: 'T', platform: 'jspsych' })], { metamodel });

  expect(model.elements[0].attributes.platform).toBe('jspsych');
  expect(metamodel.catalog.instanceAttributesOf('bpmn:Task')).toEqual(before);
});
