import { expect, test } from '@playwright/test';
import { BpmnModdle } from 'bpmn-moddle';

import { BPMN, BPMNDI, PROV, STUDYFLOW } from '@core/constants';
import { BPMN_ANCESTORS, buildCatalog } from '@core/notation';
import { fromModdleYaml } from '@core/notation/moddlePackage';
import { connectsToFixture, freshMetamodel } from '@tests/schemas';

/** The catalog's own tables: the BPMN hierarchy it walks, what a type inherits, and the connection rules a schema declares. */

/** Two small schemas, the second building on the first. */
const CORE = fromModdleYaml(`
name: Core
prefix: core
uri: http://example.test/core
enumerations:
  - { name: Format, literalValues: [{ name: CSV, value: csv }, { name: tsv, value: tsv }] }
types:
  - { name: Markdown, superClass: [String], meta: { widget: markdown } }
  - name: Table
    superClass: [bpmn:DataObjectReference]
    meta: { tags: [signal] }
    properties:
      - { name: name, isAttr: true, type: String }
      - { name: rows, isAttr: true, type: Integer, default: 3 }
      - { name: format, isAttr: true, type: Format, default: csv }
      - { name: notes, type: Markdown }
  - name: Flow
    extends: [bpmn:SequenceFlow, bpmn:Activity]
    isAbstract: true
    properties:
      - { name: bpmn:conditionExpression, type: bpmn:Expression, redefines: bpmn:SequenceFlow#conditionExpression }
  - name: Holder
    properties:
      - { name: value, isBody: true, type: Markdown }
`);

const PLUGIN = fromModdleYaml(`
name: Plugin
prefix: plugin
uri: http://example.test/plugin
enumerations:
  - { extends: core:Format, literalValues: [{ name: Parquet, value: parquet }] }
types:
  - name: Recording
    superClass: [core:Table]
    properties:
      - { name: live, isAttr: true, type: Boolean, default: true }
      - { name: name, isAttr: true, type: String, redefines: core:Table#name }
      - { name: config, type: core:Holder }
`);

test('BPMN_ANCESTORS gives every type of BPMN\'s packages the ancestors bpmn-moddle gives it, most-derived first', () => {
  const moddle = new BpmnModdle() as any;
  // A trait, which extends other types, is no type an element is: it has no entry, and is no ancestor.
  const types: string[] = Object.values<any>(moddle.registry.typeMap).filter((type) => !type.extends?.length).map((type) => type.name);
  expect(Object.keys(BPMN_ANCESTORS).sort()).toEqual(types.sort());
  for (const [type, ancestors] of Object.entries(BPMN_ANCESTORS)) {
    const theirs = moddle.getType(type).$descriptor.allTypes
      .map((ancestor: any) => ancestor.name)
      .filter((name: string) => name !== type && name in BPMN_ANCESTORS);
    expect([...ancestors].sort(), type).toEqual(theirs.sort());
    // No type comes before one that derives from it.
    ancestors.forEach((ancestor, at) => {
      for (const later of ancestors.slice(at + 1)) expect(BPMN_ANCESTORS[later], `${type} lists ${ancestor} before ${later}`).not.toContain(ancestor);
    });
  }

  // Where a type has two super types the order is the table's to say: equally near ones as BPMN writes them, but what a
  // data element holds after where it sits, whichever way round BPMN writes the two. A trait on each reaches the
  // type in this order, so an attribute list depends on it.
  const CHAINS: Record<string, string[]> = {
    'bpmn:SubProcess': ['bpmn:Activity', 'bpmn:FlowElementsContainer', 'bpmn:InteractionNode', 'bpmn:FlowNode', 'bpmn:FlowElement', 'bpmn:BaseElement'],
    'bpmn:UserTask': ['bpmn:Task', 'bpmn:Activity', 'bpmn:InteractionNode', 'bpmn:FlowNode', 'bpmn:FlowElement', 'bpmn:BaseElement'],
    'bpmn:StartEvent': ['bpmn:CatchEvent', 'bpmn:Event', 'bpmn:FlowNode', 'bpmn:InteractionNode', 'bpmn:FlowElement', 'bpmn:BaseElement'],
    'bpmn:DataObject': ['bpmn:FlowElement', 'bpmn:ItemAwareElement', 'bpmn:BaseElement'],
    'bpmn:DataObjectReference': ['bpmn:FlowElement', 'bpmn:ItemAwareElement', 'bpmn:BaseElement'],
    'bpmn:DataStoreReference': ['bpmn:FlowElement', 'bpmn:ItemAwareElement', 'bpmn:BaseElement'],
    'bpmn:DataStore': ['bpmn:RootElement', 'bpmn:ItemAwareElement', 'bpmn:BaseElement'],
    'bpmn:Process': ['bpmn:FlowElementsContainer', 'bpmn:CallableElement', 'bpmn:RootElement', 'bpmn:BaseElement'],
    'bpmn:Choreography': ['bpmn:Collaboration', 'bpmn:FlowElementsContainer', 'bpmn:RootElement', 'bpmn:BaseElement'],
    'bpmndi:BPMNShape': ['di:LabeledShape', 'di:Shape', 'di:Node', 'di:DiagramElement'],
  };
  for (const [type, chain] of Object.entries(CHAINS)) expect(BPMN_ANCESTORS[type], type).toEqual(chain);
});

test('a map names each type it lists as its package does: `BPMN.Task` is bpmn:Task, a type of BPMN\'s', () => {
  const shipped = freshMetamodel();
  const typeOf = (name: string): boolean => shipped.has(name) || shipped.catalog.enumOf(name) !== undefined;
  for (const [prefix, names] of Object.entries({ bpmn: BPMN, bpmndi: BPMNDI, studyflow: STUDYFLOW, prov: PROV })) {
    expect(Object.entries(names).filter(([key, name]) => name !== `${prefix}:${key}` || !typeOf(name)), prefix).toEqual([]);
  }
  expect(Object.values(BPMN).filter((name) => !(name in BPMN_ANCESTORS)), 'BPMN\'s own packages').toEqual([]);
});

test('connectionRule: a source\'s connectsTo list decides, a bpmn:* entry admits its subtypes, and a source without one defers', () => {
  const catalog = buildCatalog([connectsToFixture()]);
  const CASES: Array<[string | undefined, string, boolean | 'defer']> = [
    // Consent lists lab:Survey and bpmn:Gateway.
    ['lab:Consent', 'lab:Survey', true],
    ['lab:Consent', 'bpmn:ExclusiveGateway', true],
    ['lab:Consent', 'lab:Debrief', false],
    ['lab:Consent', 'bpmn:EndEvent', false],
    // Debrief lists '*'.
    ['lab:Debrief', 'lab:Consent', true],
    ['lab:Debrief', 'bpmn:EndEvent', true],
    // Survey and BPMN's own types list nothing.
    ['lab:Survey', 'lab:Consent', 'defer'],
    ['bpmn:Task', 'bpmn:Task', 'defer'],
    [undefined, 'lab:Survey', 'defer'],
  ];
  for (const [source, target, expected] of CASES) {
    expect(catalog.connectionRule(source, target), `${source} -> ${target}`).toBe(expected);
  }
});

test('a subclass inherits its parent\'s attach point, attributes, defaults and roles; data-element follows from the attach point', () => {
  const catalog = buildCatalog([CORE, PLUGIN]);
  const recording = catalog.getType('plugin:Recording')!;
  expect(recording.bpmnType).toBe('bpmn:DataObjectReference');
  expect(recording.attributes.map((spec) => spec.ns.name), 'the redefined name in its parent\'s place').toEqual([
    'plugin:name', 'core:rows', 'core:format', 'core:notes', 'plugin:live', 'plugin:config',
  ]);
  expect(recording.defaults).toEqual({ 'core:rows': 3, 'core:format': 'csv', 'plugin:live': true });
  expect([...recording.tags].sort(), 'data-element from bpmn:DataObjectReference, signal from Table').toEqual(['data-element', 'signal']);
  expect(catalog.getType('core:Holder')!.tags, 'no attach point, no data-element').toEqual([]);
});

test('a trait reaches every subtype of its BPMN types, an enum extension appends values, and a value type\'s editor reaches its attributes', () => {
  const catalog = buildCatalog([CORE, PLUGIN]);
  expect(catalog.instanceAttributesOf('bpmn:UserTask').map((spec) => spec.ns.name), 'a bpmn:Activity').toEqual(['bpmn:conditionExpression']);
  expect(catalog.instanceAttributesOf('bpmn:StartEvent'), 'not one').toEqual([]);
  expect(catalog.enumOf('core:Format')!.literals.map((literal) => literal.value)).toEqual(['csv', 'tsv', 'parquet']);
  expect(catalog.attributeOf('core:Table', 'notes')!.typeWidget, 'typed Markdown').toBe('markdown');
  expect(catalog.attributeOf('plugin:Recording', 'config'), 'typed Holder, whose body is Markdown').toMatchObject({
    bodyProp: 'value', bodyType: 'core:Markdown', typeWidget: 'markdown',
  });
});

test('a template names its first element\'s schema type in either spelling a file takes', () => {
  const lab = fromModdleYaml(`
name: Lab
prefix: lab
uri: http://example.test/lab
types:
  - { name: Survey, superClass: [bpmn:Task] }
templates:
  - elements:
      Long:
        type: Task
        name: Long
        extensionElements:
          - type: lab:Survey
  - elements:
      Short:
        type: Task
        name: Short
        extensions:
          lab:Survey: {}
`);
  const templates = buildCatalog([lab]).allTemplates();
  expect(templates.map((template) => [template.name, template.extensionType])).toEqual([['Long', 'lab:Survey'], ['Short', 'lab:Survey']]);
});
