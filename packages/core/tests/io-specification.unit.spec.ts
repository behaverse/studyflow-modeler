import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { studyToXml, xmlToStudy } from '@core/document';
import { studyText } from '@core/model/yaml/text';
import { freshMetamodel, freshModdle, xmlOf, yamlOf } from '@tests/schemas';
import { exampleNames, exampleText } from '@tests/utils';

/** The BPMN XML a study writes carries the full `ioSpecification`; reading it back folds it into the data associations. */

/** Draws its data associations in core types alone. */
const STATE_PROPERTIES_FIXTURE = path.join(process.cwd(), 'packages/core/tests/fixtures/state-properties.studyflow.yaml');

/** The activity of that id, as moddle reads the XML: the structure, not the serializer's spelling of it. */
async function activityOf(xml: string, id: string): Promise<any> {
  const { rootElement } = await freshModdle().fromXML(xml);
  const walk = (containers: any[]): any[] => containers.flatMap((c) => [c, ...walk(c.flowElements ?? [])]);
  return walk(rootElement.rootElements).find((el: any) => el.id === id);
}

test.describe('standard-BPMN ioSpecification boundary', () => {
  test('a study written as standard BPMN folds back to the shipped YAML', async () => {
    const fixture = readFileSync(STATE_PROPERTIES_FIXTURE, 'utf8');

    // Another BPMN tool reads a data input per bound source, named after it, and `result` for the output.
    const standard = await xmlOf(fixture);
    const activity = await activityOf(standard, 'Run_Trial');
    const io = activity.ioSpecification;
    expect(io.dataInputs.map((input: any) => input.name)).toEqual(['arm']);
    expect(io.dataOutputs.map((output: any) => output.name)).toEqual(['result']);
    expect(io.inputSets[0].dataInputRefs).toEqual(io.dataInputs);
    expect(io.outputSets[0].dataOutputRefs).toEqual(io.dataOutputs);
    expect(activity.dataInputAssociations.map((assoc: any) => assoc.targetRef)).toEqual(io.dataInputs);
    expect(activity.dataOutputAssociations.map((assoc: any) => assoc.sourceRef[0])).toEqual(io.dataOutputs);

    const CASES = [
      ...exampleNames.map((name): [string, string] => [name, exampleText(name)]),
      ['the state-properties fixture', fixture] as [string, string],
    ].filter(([, text]) => /data(Input|Output)Associations:/.test(text));
    for (const [name, text] of CASES) {
      expect(await yamlOf(await xmlOf(text)), name).toBe(text);
    }
  });

  test('an association that sources from nothing survives lower -> fold unchanged', async () => {
    const compact = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="phantom_binding" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Step" name="Step">
      <bpmn:dataInputAssociation id="DIA_1" />
    </bpmn:task>
  </bpmn:process>
</bpmn:definitions>`;

    const standard = await studyToXml(await xmlToStudy(compact, freshMetamodel()));
    // An unnamed source still gets a data input, named for what it is.
    expect((await activityOf(standard, 'Step')).ioSpecification.dataInputs.map((input: any) => input.name)).toEqual(['input']);
    expect(standard).not.toContain('transformation');

    const folded = await xmlToStudy(standard, freshMetamodel());
    const text = studyText(folded.study, folded.metamodel);
    expect(text).not.toContain('transformation');
    expect(text).not.toContain('ioSpecification');

    expect(await studyToXml(folded)).toBe(standard);
  });

  test('a multi-instance activity folds its ioSpecification back, unless its loop reads one of the data inputs it declares', async () => {
    const standard = (loopInput: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="loop_io" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:subProcess id="Each">
      <bpmn:ioSpecification id="Each_io">
        <bpmn:dataInput id="Each_in" name="list" />
        <bpmn:inputSet id="Each_inputSet"><bpmn:dataInputRefs>Each_in</bpmn:dataInputRefs></bpmn:inputSet>
        <bpmn:outputSet id="Each_outputSet" />
      </bpmn:ioSpecification>
      <bpmn:dataInputAssociation id="In_List">
        <bpmn:sourceRef>List_Ref</bpmn:sourceRef>
        <bpmn:targetRef>Each_in</bpmn:targetRef>
      </bpmn:dataInputAssociation>
      <bpmn:multiInstanceLoopCharacteristics>
        <bpmn:loopDataInputRef>${loopInput}</bpmn:loopDataInputRef>
      </bpmn:multiInstanceLoopCharacteristics>
    </bpmn:subProcess>
    <bpmn:dataStoreReference id="List_Ref" dataStoreRef="List" />
  </bpmn:process>
  <bpmn:dataStore id="List" name="list" />
</bpmn:definitions>`;
    for (const [loopInput, kept] of [['List_Ref', false], ['Each_in', true]] as const) {
      const folded = await xmlToStudy(standard(loopInput), freshMetamodel());
      expect(studyText(folded.study, folded.metamodel).includes('ioSpecification'), loopInput).toBe(kept);
    }
  });
});
