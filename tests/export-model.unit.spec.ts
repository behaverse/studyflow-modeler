import { expect, test } from '@playwright/test';

import { fakeExportModel, wrapperElement } from './exporterFixture';
import { freshMetamodel } from './schemas';

/** The semantic model every interchange export reads (`buildExportModel`). */

test('building the export model leaves the catalog as it was', () => {
  // It lists an element's own attributes and its wrapper's. Adding the wrapper's to the catalog's list for the BPMN
  // type made every later write of, say, `platform` land on the task instead of on its wrapper.
  const metamodel = freshMetamodel();
  const before = [...metamodel.catalog.instanceAttributesOf('bpmn:Task')];
  const model = fakeExportModel([wrapperElement('bpmn:Task', 'cognitive:CognitiveTask', { id: 'T', platform: 'jspsych' })], { metamodel });

  expect(model.elements[0].attributes.platform).toBe('jspsych');
  expect(metamodel.catalog.instanceAttributesOf('bpmn:Task')).toEqual(before);
});
