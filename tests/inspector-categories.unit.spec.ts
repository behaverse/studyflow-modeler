import { expect, test } from '@playwright/test';

import { getAttributesByCategory, inlineFields, sectionHead } from '@modeler/features/inspector/categories';
import { studyModel } from './schemas';

test('a section lists id and name as order 0: before an attribute of order 1', () => {
  const model = studyModel(`id: D
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    P_1:
      type: DataObjectReference
      extensionElements:
        - type: studyflow:Parameters
          values: 'trials: 10'
`);
  const general = getAttributesByCategory(model, model.get('P_1')!)['General'].map((attrDef) => attrDef.ns?.name ?? attrDef.name);
  expect(general).toEqual(['bpmn:id', 'bpmn:name', 'studyflow:values']);
});

test('the inline inspector shows a step\'s name, then the fields its schema marks for it, and not its id', () => {
  const model = studyModel(`id: D
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    T_1:
      type: Task
      name: Read
    G_1:
      type: ExclusiveGateway
`);
  const fields = (id: string) => inlineFields(model, model.get(id)!).map((attrDef) => attrDef.ns?.name ?? attrDef.name);
  expect(fields('T_1')).toEqual(['bpmn:name', 'studyflow:duration']);
  expect(fields('G_1'), 'a type no schema marks shows its name alone').toEqual(['bpmn:name']);
});

test('a schema\'s own section is named for what it holds, the type, on an element of one of its types; any other by its category', () => {
  const model = studyModel(`id: D
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    C_1:
      type: cognitive:CognitiveTask
      name: Flanker
    T_1:
      type: Task
`);
  const titles = (id: string) => Object.keys(getAttributesByCategory(model, model.get(id)!)).map((category) => sectionHead(model, model.get(id)!, category).title);
  expect(titles('C_1')).toEqual(['General', 'Cognitive Task', 'Documentation', 'Schedule', 'Execution']);
  expect(titles('T_1')).toEqual(['General', 'Documentation', 'Schedule', 'Execution']);
  // A section says what it is for on hover, in the schema's words.
  expect(sectionHead(model, model.get('T_1')!, 'Schedule').description).toMatch(/schedule/i);
});
