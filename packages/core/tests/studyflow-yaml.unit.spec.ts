import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';
import * as yaml from 'js-yaml';

import { studyToXml } from '@core/document';
import { exampleNames as examples, exampleText } from '@tests/utils';
import { metamodelOf } from '@core/model/packages';
import { readStudy, studyText } from '@core/model/yaml/text';
import { fromModdleYaml } from '@core/notation/moddlePackage';
import { freshMetamodel, loadSchemaModels, studyModel, xmlOf, yamlOf } from '@tests/schemas';

const STATE_PROPERTIES_FIXTURE = path.join(process.cwd(), 'packages/core/tests/fixtures/state-properties.studyflow.yaml');

test.describe('studyflow YAML format', () => {
  test('the long spellings still load: value wrappers, YAML as text, an element list, a diagram section, geometry as mappings and on elements', async () => {
    const legacy = `
definitions:
  id: legacy_demo
  targetNamespace: http://bpmn.io/schema/bpmn
  xmlns:studyflow: https://w3id.org/studyflow/core
elements:
  - type: bpmn:Process
    id: P
    extensionElements:
      values:
        - type: studyflow:Study
    flowElements:
      - type: bpmn:StartEvent
        id: Start
        outgoing: [F1]
      - type: bpmn:Task
        id: T1
        bounds: { x: 100, "y": 0, width: 100, height: 80 }
        extensionElements:
          values:
            - type: cognitive:CognitiveTask
              platform: jspsych
        incoming: [F1]
        outgoing: [F2]
      - type: bpmn:DataObjectReference
        id: C1
        extensionElements:
          values:
            - type: studyflow:Parameters
              values: |
                Timelines:
                  XCIT_NB_01:
      - type: bpmn:EndEvent
        id: End
        incoming: [F2]
      - type: bpmn:SequenceFlow
        id: F1
        sourceRef: Start
        targetRef: T1
        waypoint: [{ x: 36, "y": 18 }, { x: 100, "y": 18 }]
      - type: bpmn:SequenceFlow
        id: F2
        sourceRef: T1
        targetRef: End
diagram:
  - id: BPMNDiagram_1
    plane:
      id: BPMNPlane_1
      bpmnElement: P
      planeElement:
        - type: bpmndi:BPMNShape
          id: Start_di
          bpmnElement: Start
          bounds: { x: 160, "y": 180, width: 36, height: 36 }
`;
    const xml = await xmlOf(legacy);
    // The study model reads the long spellings into what the file writes.
    const metamodel = freshMetamodel();
    expect(studyText(readStudy(legacy, metamodel), metamodel)).toBe(await yamlOf(xml));
    expect(xml).toContain('XCIT_NB_01');
    expect(xml).toContain('Start_di');

    const doc: any = yaml.load(await yamlOf(xml));
    expect(doc.id).toBe('legacy_demo');
    // The namespaces are the schemas the study uses, and BPMN's default target namespace goes without saying.
    expect(doc.schemas).toEqual({ cognitive: 'https://w3id.org/studyflow/cognitive', studyflow: 'https://w3id.org/studyflow/core' });
    expect(doc.definitions).toBeUndefined();
    expect(doc.diagram).toBeUndefined();
    const process = doc.P;
    // An extension entry is keyed by its type in the `extensions` of the BPMN element that holds it.
    expect(process).toMatchObject({ type: 'Process', extensions: { 'studyflow:Study': {} } });
    expect(process.elements.T1).toMatchObject({ type: 'Task', extensions: { 'cognitive:CognitiveTask': { platform: 'jspsych' } } });
    expect(process.elements.C1.extensions['studyflow:Parameters'].values).toEqual({ Timelines: { XCIT_NB_01: null } });
    // Wherever the drawing was written, on an element or in a diagram section, it is written back as the one layout map.
    expect(process.elements.T1.bounds).toBeUndefined();
    expect(doc.layout.Start).toBe('160 180 36 36');
    expect(doc.layout.T1).toBe('100 0 100 80');
    expect(doc.layout.F1).toBe('36,18 100,18');
  });

  test('the short spellings: bare types, implied flow types, one-line geometry, an arrow, one key per colour', async () => {
    const doc = `
id: short_demo
schemas:
  studyflow: https://w3id.org/studyflow/core
P:
  type: Process
  elements:
    Start:
      type: StartEvent
      bounds: 0 0 36 36
    T1:
      type: Task
      name: Read
      bounds: 100 0 100 80
      fill: "#dbe8f5"
      stroke: "#4a6f9c"
      font: "bold right #4a6f9c"
    End:
      type: EndEvent
      bounds: 300 0 36 36
      label: 290 40 56 14
    F1: Start -> T1
    F2:
      name: done
      source: $T1
      target: $End
      waypoint: 200,40 300,40
  artifacts:
    Note_1:
      text: hello
    Assoc_1: Note_1 -> T1
`;
    const xml = await xmlOf(doc);
    expect(xml).toMatch(/<bpmn2?:task id="T1" name="Read">/);
    expect(xml).toMatch(/<bpmn2?:sequenceFlow id="F1" sourceRef="Start" targetRef="T1" \/>/);
    expect(xml).toMatch(/<bpmn2?:sequenceFlow id="F2" name="done" sourceRef="T1" targetRef="End" \/>/);
    expect(xml).toMatch(/<bpmn2?:textAnnotation id="Note_1">/);
    expect(xml).toMatch(/<bpmn2?:association id="Assoc_1" sourceRef="Note_1" targetRef="T1" \/>/);
    // Implied by the flows, so derived on load.
    expect(xml).toMatch(/:outgoing>F1</);
    expect(xml).toMatch(/:incoming>F1</);
    expect(xml).toMatch(/<dc:Bounds x="100" y="0" width="100" height="80" \/>/);
    expect(xml).toMatch(/<di:waypoint x="200" y="40" \/>/);
    expect(xml).toMatch(/<bpmndi:BPMNLabel>\s*<dc:Bounds x="290" y="40" width="56" height="14" \/>/);
    // One colour key writes both DI vocabularies.
    expect(xml).toContain('color:background-color="#dbe8f5"');
    expect(xml).toContain('bioc:fill="#dbe8f5"');
    expect(xml).toContain('color:border-color="#4a6f9c"');
    expect(xml).toContain('bioc:stroke="#4a6f9c"');
    expect(xml).toContain('studyflow:font="bold right #4a6f9c"');

    const back: any = yaml.load(await yamlOf(xml));
    expect(back.layout.T1).toEqual({ bounds: '100 0 100 80', fill: '#dbe8f5', stroke: '#4a6f9c', font: 'bold right #4a6f9c' });
    // An arrow reads as the edge it draws, which is written as its two ends.
    expect(back.P.elements.F1).toEqual({ source: '$Start', target: '$T1' });
    expect(back.P.artifacts.Assoc_1).toEqual({ source: '$Note_1', target: '$T1' });
  });

  test('a look written on an element whose geometry is the layout\'s, or not drawn yet, is its drawing\'s', () => {
    const warnings: string[] = [];
    const model = studyModel(`id: looks
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
P:
  type: Process
  flowElements:
    A:
      type: Task
      fill: "#dcebd6"
    B:
      type: Task
    F1:
      sourceRef: A
      targetRef: B
      stroke: "#5c8a55"
layout:
  A:
    bounds: 0 0 100 80
`, (message) => warnings.push(message));
    expect(warnings).toEqual([]);
    expect(model.study.layout).toEqual({ A: { bounds: '0 0 100 80', fill: '#dcebd6' }, F1: { stroke: '#5c8a55' } });
    expect(model.get('F1')).not.toHaveProperty('stroke');
    // Read back as written: a look awaiting its route stays the flow's.
    const text = studyText(model.study, model.metamodel);
    expect(studyModel(text, (message) => warnings.push(message)).study.layout).toEqual(model.study.layout);
    expect(warnings).toEqual([]);
  });

  test('a reference to an id the file does not hold is left out with a warning, and the rest reads', () => {
    const warnings: string[] = [];
    const model = studyModel(`id: dangling
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
P:
  type: Process
  flowElements:
    A:
      type: Task
    F1: A -> Gone
`, (message) => warnings.push(message));
    expect(warnings).toEqual([expect.stringMatching(/targetRef names 'Gone', which no element is/)]);
    expect([...model.elements()].map((el) => el.id)).toEqual(['P', 'A', 'F1']);
    expect(model.get('F1')).toEqual({ type: 'bpmn:SequenceFlow', id: 'F1', sourceRef: 'A' });
  });

  test('a Parameters text round-trips XML <-> YAML: markup unsafe in XML is escaped, a comment survives, a list is its text, and text an edit wrote is its mapping', async () => {
    const doc = (values: string) => `
id: values_demo
schemas:
  studyflow: https://w3id.org/studyflow/core
P:
  type: Process
  elements:
    C1:
      type: DataObjectReference
      extensions:
        studyflow:Parameters:
          values: ${values}
`;
    const valuesOf = (text: string): unknown => (yaml.load(text) as any).P.elements.C1.extensions['studyflow:Parameters'].values;
    // Raw `<`/`&` in the text would break the export.
    const markup = await xmlOf(doc('\n            stimulus: "<p>&lt; L &amp; R <<< </p>"'));
    expect(markup).not.toContain('<<<');
    expect((valuesOf(await yamlOf(markup)) as any).stimulus).toBe('<p>&lt; L &amp; R <<< </p>');

    // YAML with a comment stays text: folded into a mapping, it would come back without its comment.
    const comment = 'triggerChannel: markers  # sent with the biosignals';
    const commented = await xmlOf(doc(`"${comment}"`));
    expect(commented).toContain(comment);
    expect(valuesOf(await yamlOf(commented))).toBe(comment);

    // A list is no mapping, so it is read as its text, which is all the XML holds.
    const list = await xmlOf(doc('[1, 2]'));
    expect(valuesOf(await yamlOf(list))).toBe('- 1\n- 2\n');

    // An edit's text is spelled as the mapping a re-read holds, so the file does not depend on whether one came between.
    const edited = studyModel(doc('{ seed: 1 }'));
    edited.setAttribute(edited.get('C1')!, 'values', '{ seed: 2 }');
    const text = studyText(edited.study, edited.metamodel);
    expect(valuesOf(text)).toEqual({ seed: 2 });
    expect(await studyToXml(edited)).toBe(await xmlOf(text));
  });

  test('extension entries nest under `extensions`, each under its type; typed straight on the element or as BPMN\'s one list, they read the same; interleaving types keep the list', () => {
    const study = (entries: string): string => `id: entries
schemas:
  cognitive: https://w3id.org/studyflow/cognitive
  prov: https://w3id.org/studyflow/prov
  studyflow: https://w3id.org/studyflow/core

P:
  type: Process
  extensions:
    studyflow:Study: {}
  elements:
    T:
      type: Task
${entries}`;
    const written = study(`      extensions:
        cognitive:CognitiveTask:
          platform: jspsych
        prov:Activity:
          - {action: executed, run: r1}
          - {action: executed, run: r2}
`);
    const metamodel = freshMetamodel();
    const spelled = (text: string): string => studyText(readStudy(text, metamodel), metamodel);
    expect(spelled(written)).toBe(written);
    // The shorthands: each entry as a prefixed key straight on its element, and BPMN's one list, each entry with its type.
    expect(spelled(study(`      cognitive:CognitiveTask:
        platform: jspsych
      prov:Activity:
        - {action: executed, run: r1}
        - {action: executed, run: r2}
`))).toBe(written);
    expect(spelled(study(`      extensions:
        - type: cognitive:CognitiveTask
          platform: jspsych
        - {type: prov:Activity, action: executed, run: r1}
        - {type: prov:Activity, action: executed, run: r2}
`))).toBe(written);
    // Keying by type would reorder entries whose types interleave, so they stay BPMN's one list.
    const interleaved = study(`      extensions:
        - type: prov:Activity
          action: executed
          run: r1
        - type: cognitive:CognitiveTask
          platform: jspsych
        - type: prov:Activity
          action: executed
          run: r2
`);
    expect(spelled(interleaved)).toBe(interleaved);
  });

  test('a message flow names its message, and the message its item definition, through a round trip', async () => {
    const text = `id: msg
schemas:
  studyflow: https://w3id.org/studyflow/core
C:
  type: Collaboration
  participants:
    Screen:
      process: $S
    Robot:
      process: $R
  messageFlows:
    Msg_Trial:
      source: $Play
      target: $Answer
      message: $Trial
Trial:
  type: Message
  item: $Trial_Item
Trial_Item:
  type: ItemDefinition
  structure: cognitive:Trial
S:
  type: Process
  elements:
    Play:
      type: Task
R:
  type: Process
  elements:
    Answer:
      type: ReceiveTask
`;
    const xml = await xmlOf(text);
    expect(xml).toContain('messageRef="Trial"');
    expect(xml).toContain('<bpmn:message id="Trial" itemRef="Trial_Item" />');
    expect(xml).toContain('<bpmn:itemDefinition id="Trial_Item" structureRef="cognitive:Trial" />');
    // No element of the cognitive plugin is written, so only its message names the prefix, which the XML still declares.
    expect(xml).toContain('xmlns:cognitive="https://w3id.org/studyflow/cognitive"');
    const back = await yamlOf(xml);
    expect(back).toContain('schemas:\n  cognitive: https://w3id.org/studyflow/cognitive\n');
    expect(back).toContain('      message: $Trial\n');
    expect(back).toContain('Trial:\n  type: Message\n  item: $Trial_Item\n');
    expect(back).toContain('Trial_Item:\n  type: ItemDefinition\n  structure: cognitive:Trial\n');
  });

  test('a text of several lines, none longer than the width, stays a literal block however deep it sits', () => {
    // The line fits the width only unindented; the YAML library counts indentation, so the block folds, each line break a blank line.
    const line = 'Each message is one trial and lists the answers it accepts under ResponseOptions; answer with one of them, exactly.';
    expect(line.length).toBeLessThanOrEqual(120);
    expect(line.length + 12).toBeGreaterThan(120);
    const template = `          template: |
            You are taking a computerised test one trial at a time.
            ${line}

            Any other reply is a lost trial.
`;
    const text = `schemas:
  agentic: https://w3id.org/studyflow/agentic
  studyflow: https://w3id.org/studyflow/core

P:
  type: Process
  elements:
    Prompt:
      type: DataObjectReference
      extensions:
        agentic:Prompt:
${template}`;
    const metamodel = freshMetamodel();
    expect(studyText(readStudy(text, metamodel), metamodel)).toContain(template);
  });

  test('a schema is named by an attribute its trait lends an element, which the file writes bare', () => {
    // A domain schema whose one type is a trait: nothing of it is written with its prefix.
    const lab = fromModdleYaml(`
name: Lab
prefix: lab
uri: https://example.org/schemas/lab
xml:
  tagAlias: lowerCase
version: '26.1.1'
types:
  - name: Bench
    extends:
      - bpmn:Task
    isAbstract: true
    properties:
      - name: bench
        isAttr: true
        type: String
`, 'lab.moddle.yaml');
    const metamodel = metamodelOf([...loadSchemaModels(), lab]);
    const text = `schemas:
  studyflow: https://w3id.org/studyflow/core

P:
  type: Process
  elements:
    Weigh:
      type: Task
      lab:bench: B2
`;
    const written = studyText(readStudy(text, metamodel), metamodel);
    expect(written).toContain('schemas:\n  lab: https://example.org/schemas/lab\n  studyflow: https://w3id.org/studyflow/core\n');
    expect(written).toContain('      type: Task\n      bench: B2\n');
  });

  test('a data store one reference shows is written inside it, a root element all the same; the long form still loads', async () => {
    const text = `schemas:
  studyflow: https://w3id.org/studyflow/core

S:
  type: Process
  elements:
    Tally_Ref:
      type: DataStoreReference
      dataStore:
        id: Tally
        name: tally
        item: $Item_Count
        value: 0

    Count:
      type: Task
      outputs:
        Out_Tally:
          target: $Tally_Ref
          transformation: tally + 1

Item_Count:
  type: ItemDefinition
  structure: integer
`;
    const xml = await xmlOf(text);
    expect(xml).toContain('<bpmn:dataStoreReference id="Tally_Ref" dataStoreRef="Tally" />');
    expect(xml).toMatch(/<\/bpmn:process>\s*<bpmn:dataStore id="Tally" itemSubjectRef="Item_Count" name="tally" studyflow:value="0" \/>\s*<bpmn:itemDefinition/);
    expect(await yamlOf(xml)).toBe(text);

    const long = text.replace(/dataStore:\n(?: {8}.*\n)+/, 'dataStore: $Tally\n')
      .replace('Item_Count:', 'Tally:\n  type: DataStore\n  name: tally\n  item: $Item_Count\n  value: 0\n\nItem_Count:');
    expect(await xmlOf(long)).toBe(xml);
  });

  test('a data store two references show, or one written apart from the root drawing it, stays a root entry', async () => {
    for (const text of [`schemas:
  studyflow: https://w3id.org/studyflow/core

S:
  type: Process
  elements:
    In_Ref:
      type: DataStoreReference
      dataStore: $Tally

    Out_Ref:
      type: DataStoreReference
      dataStore: $Tally

Tally:
  type: DataStore
  name: tally
`, `schemas:
  studyflow: https://w3id.org/studyflow/core

S:
  type: Process
  elements:
    Tally_Ref:
      type: DataStoreReference
      dataStore: $Tally

Item_Count:
  type: ItemDefinition
  structure: integer

Tally:
  type: DataStore
  name: tally
`]) {
      expect(await yamlOf(await xmlOf(text))).toBe(text);
    }
  });

  test('a conditional boundary event and the loop markers keep their spelling through a round trip', async () => {
    // An expression is a string, so a bare cardinality is quoted; a standard loop names no type, and is `true` when empty.
    const text = `id: cohort
schemas:
  studyflow: https://w3id.org/studyflow/core

S:
  type: Process
  elements:
    Subject:
      type: SubProcess
      loopCharacteristics:
        type: MultiInstanceLoopCharacteristics
        cardinality: "4"
      elements:
        S0:
          type: StartEvent

    Play:
      type: Task
      loopCharacteristics:
        type: MultiInstanceLoopCharacteristics
        sequential: true
        cardinality:
          type: FormalExpression
          body: "3"
          language: feel

    Again:
      type: Task
      loopCharacteristics: true

    Noisy:
      type: BoundaryEvent
      condition: "{Play.failedTrialRate} > 0.2"
      attachedTo: $Play
`;
    const xml = await xmlOf(text);
    expect(xml).toContain('<bpmn:multiInstanceLoopCharacteristics>');
    expect(xml).toContain('<bpmn:multiInstanceLoopCharacteristics isSequential="true">');
    expect(xml).toContain('<bpmn:standardLoopCharacteristics />');
    expect(xml).toContain('<bpmn:loopCardinality xsi:type="bpmn:tFormalExpression" language="feel">3</bpmn:loopCardinality>');
    expect(xml).toMatch(/<bpmn:loopCardinality xsi:type="bpmn:tFormalExpression">4<\/bpmn:loopCardinality>/);
    expect(xml).toMatch(/<bpmn:condition xsi:type="bpmn:tFormalExpression">\{Play.failedTrialRate\} &gt; 0.2<\/bpmn:condition>/);
    expect(await yamlOf(xml)).toBe(text);
  });

  test('lanes inside a sub-process, and a pool\'s participant multiplicity, keep their spelling through a round trip', async () => {
    // BPMN puts `laneSets` on any FlowElementsContainer, a sub-process included; `participantMultiplicity` says how many
    // instances of a participant's process run.
    const text = `id: divided
schemas:
  studyflow: https://w3id.org/studyflow/core

C:
  type: Collaboration
  participants:
    Pool_Subjects:
      name: Subjects
      multiplicity:
        minimum: 4
        maximum: 4
      process: $P

P:
  type: Process
  elements:
    Session:
      type: SubProcess
      laneSets:
        LaneSet_Session:
          lanes:
            Lane_Screen:
              name: Screen
              nodes: $S0

            Lane_Model:
              name: Model
      elements:
        S0:
          type: StartEvent

layout:
  Pool_Subjects: 40 40 800 400
  Session: 100 100 600 260
  Lane_Screen: 130 100 570 130
  Lane_Model: 130 230 570 130
  S0: 200 140 36 36
`;
    const xml = await xmlOf(text);
    expect(xml).toContain('<bpmn:participantMultiplicity minimum="4" maximum="4" />');
    // The lane set is the sub-process's own, not the process's.
    expect(xml).toMatch(/<bpmn:subProcess id="Session">\s*<bpmn:laneSet id="LaneSet_Session">/);
    expect(xml).toContain('<bpmn:flowNodeRef>S0</bpmn:flowNodeRef>');
    expect(await yamlOf(xml)).toBe(text);
  });

  test('a pool diagram with no `diagram:` node draws its collaboration, whose Study takes the state', async () => {
    const xml = await xmlOf(`id: pools
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  extensionElements:
    - type: studyflow:Study
  participants:
    Pool:
      processRef: P
      bounds: 0 0 600 250
P:
  type: Process
  flowElements:
    Start:
      type: StartEvent
      bounds: 100 100 36 36
state:
  Start:
    count: 1
`);
    expect(xml).toContain('<bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="C">');
    expect(xml).toMatch(/<bpmn:collaboration id="C">\s*<bpmn:extensionElements>\s*<studyflow:study>\s*<studyflow:state>\{"Start":\{"count":1\}\}</);
    expect(xml).toMatch(/<bpmn:process id="P">\s*<bpmn:startEvent/);
  });

  test('a plane naming the process beside a pool\'s collaboration keeps its `diagram:` node, so the process stays drawn', async () => {
    // Without the node the reader would infer the collaboration, and a snapshot restored from it would draw a different root.
    const text = `id: named
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Pool:
      processRef: P
P:
  type: Process
  flowElements:
    Start:
      type: StartEvent
      bounds: 100 100 36 36
diagram:
  - id: D
    plane:
      id: DP
      bpmnElement: P
`;
    const written = await yamlOf(await xmlOf(text));
    expect(studyModel(written).primaryRoot()?.id).toBe('P');
  });

  test('a reference to an element the study no longer holds is left out with a warning, so the file reads back', () => {
    const model = studyModel(`id: dangling
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
P:
  type: Process
  flowElements:
    Split:
      type: ExclusiveGateway
      default: Flow_2
    A:
      type: Task
    B:
      type: Task
    Flow_1:
      sourceRef: Split
      targetRef: A
    Flow_2:
      sourceRef: Split
      targetRef: B
`);
    // Deleted the way a careless edit would: unfiled, but still the gateway's default.
    model.unfile(model.get('Flow_2')!);

    const warnings: string[] = [];
    const text = studyText(model.study, model.metamodel, (message) => warnings.push(message));
    expect(warnings).toEqual([expect.stringMatching(/'Split' refers by default to 'Flow_2'/)]);
    expect(studyModel(text).get('Split')).not.toHaveProperty('default');
  });

  test('an element from a namespace no schema declares is spelled by its attributes and its children\'s texts, and one holding more is dropped, with a warning, so the YAML reads back', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:lab="http://example.org/lab" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="P">
    <bpmn:task id="T">
      <bpmn:extensionElements>
        <camunda:inputOutput><camunda:inputParameter name="x">1</camunda:inputParameter></camunda:inputOutput>
      </bpmn:extensionElements>
    </bpmn:task>
    <bpmn:task id="R">
      <bpmn:extensionElements>
        <lab:rig platform="x"><lab:note>a</lab:note></lab:rig>
      </bpmn:extensionElements>
    </bpmn:task>
  </bpmn:process>
</bpmn:definitions>`;
    const opened: string[] = [];
    const text = await yamlOf(xml, (message) => opened.push(message));
    expect(text).not.toContain('camunda:inputOutput');
    expect(opened).toEqual([expect.stringMatching(/^T: <camunda:inputOutput> is from a namespace no loaded schema declares/)]);
    expect(studyModel(text).get('T')).not.toHaveProperty('extensionElements');
    // A child's text is a list even when it is one, so it is written back as a child, not as an attribute.
    expect(text).toContain('    R:\n      type: Task\n      extensions:\n        lab:rig:\n          platform: x\n          note:\n            - a\n');
    expect(await xmlOf(text)).toContain('<lab:rig platform="x">\n          <lab:note>a</lab:note>\n        </lab:rig>');
  });

  test('an id two elements share is reported: a reference to it could reach only one', () => {
    const warnings: string[] = [];
    readStudy({ definitions: {}, elements: {
      Outer: { type: 'SubProcess', flowElements: { Twin: { type: 'Task' }, Inner: { type: 'SubProcess', flowElements: { Twin: { type: 'Task' } } } } },
    } }, freshMetamodel(), (message) => warnings.push(message));
    expect(warnings).toEqual([expect.stringMatching(/'Twin'.*two elements/)]);
  });

  test('`studyflow validate` flags the attributes the modeler flags on open, and the own `icon` and `font` are declared', async () => {
    const text = `id: s
definitions: {}
Study:
  type: Process
  flowElements:
    Game:
      type: ChoreographyTask
      icon: iconify ph--game-controller
      extensionElements:
        - type: cognitive:CognitiveTask
    Chain:
      type: SubProcess
      studyflow:icon: iconify ph--link
      studyflow:colour: red
      bounds: 0 0 100 80
      font: bold
`;
    // The CLI reads the YAML alone; the modeler then reads the XML written from it with moddle's reader.
    const read: string[] = [];
    const xml = await studyToXml(studyModel(text, (message) => read.push(message)));
    const opened: string[] = [];
    await yamlOf(xml, (message) => opened.push(message));

    expect(read).toEqual([expect.stringMatching(/unknown attribute <studyflow:colour>.*SubProcess/)]);
    expect(opened).toEqual([expect.stringMatching(/^Chain: .*<studyflow:colour>/)]);
    // A typed element's own icon is the element's: its extension entry is no BPMN element, and no trait reaches it.
    expect(xml).toMatch(/<bpmn:task [^>]*studyflow:icon="iconify ph--game-controller"/);
    expect(xml).toContain('studyflow:icon="iconify ph--link"');
  });

  test('a flow node at the top level, which BPMN drops, is flagged by `studyflow validate` as by the modeler on open', async () => {
    const text = `id: s
definitions: {}
Study:
  type: Process
  flowElements:
    Start:
      type: StartEvent
Loose:
  type: ServiceTask
`;
    const read: string[] = [];
    const xml = await studyToXml(studyModel(text, (message) => read.push(message)));
    const opened: string[] = [];
    await yamlOf(xml, (message) => opened.push(message));

    expect(read).toEqual([expect.stringMatching(/unrecognized element <bpmn:ServiceTask> 'Loose'/)]);
    expect(opened).toEqual([expect.stringContaining('unrecognized element <bpmn:serviceTask>')]);
  });

  // A PNG example is read by the YAML it embeds, so every example is held to the writer's spelling.
  for (const [name, read] of [
    ...examples.map((example) => [example, () => exampleText(example)] as const),
    ['the state-properties fixture', () => readFileSync(STATE_PROPERTIES_FIXTURE, 'utf8')] as const,
  ]) {
    test(`${name}: spelled the way the modeler writes it`, async () => {
      const text = read();
      expect(await yamlOf(await xmlOf(text))).toBe(text);
      // The study model reads it and writes it back as it is.
      const metamodel = freshMetamodel();
      expect(studyText(readStudy(text, metamodel), metamodel)).toBe(text);
    });
  }
});
