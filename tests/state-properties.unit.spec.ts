import { expect, test } from '@playwright/test';

import { Study } from '@canvas/index.ts';
import type { Element } from '@core/model/index';
import { editDataStores, editProperties, setDataStore, type ListEdit } from '@modeler/features/inspector/edits';
import { getDataStores, getPropertiesInScope, itemTypeOptions } from '@modeler/features/inspector/stateProperties';
import { freshMetamodel, studyModel } from './schemas';

/** State as BPMN's own declared variables. */

const HEAD = 'id: Defs\ndefinitions:\n  targetNamespace: http://bpmn.io/schema/bpmn\n';

const studyOf = (body: string) => Study.open(HEAD + body, { metamodel: freshMetamodel() });

const propertiesOf = (element: Element): Element[] => (element.properties as Element[] | undefined) ?? [];

test('a scope adds properties by the next free id, and types them with one item definition per structure', async () => {
  const study = await studyOf(`Item_Series:
  type: ItemDefinition
  structureRef: pandas.Series
S:
  type: Process
  properties:
    Property_1: { name: kept }
`);
  const update = (edit: ListEdit) => editProperties(study, 'S', edit);
  const add = () => update({ action: 'add' });
  const retype = (id: string, itemType: string) => update({ action: 'retype', id, itemType });
  const typeOf = (id: string) => propertiesOf(study.element('S')!).find((p) => p.id === id)!.itemSubjectRef;

  add();
  add();
  expect(propertiesOf(study.element('S')!).map((p) => p.id), 'Property_1 is taken').toEqual(['Property_1', 'Property_2', 'Property_3']);

  retype('Property_2', 'string');
  retype('Property_3', 'string');
  expect(typeOf('Property_2'), 'a new structure gets an item definition').toBe('ItemDefinition_string');
  expect(typeOf('Property_3'), 'the same structure shares it').toBe(typeOf('Property_2'));
  retype('Property_1', 'pandas.Series');
  expect(typeOf('Property_1'), 'a structure the file declares keeps its item definition').toBe('Item_Series');
  retype('Property_2', 'dict[str, int]');
  expect(typeOf('Property_2'), 'a type is free text; its id keeps the NCName characters').toBe('ItemDefinition_dict_str__int_');
  retype('Property_3', '');
  expect(typeOf('Property_3'), 'untyped').toBeUndefined();

  // The type field suggests the built-in types, then the file's own, each once.
  const options = itemTypeOptions(study.model);
  expect(options.slice(-2)).toEqual(['dict[str, int]', 'pandas.Series']);
  expect(options.filter((type) => type === 'string')).toHaveLength(1);
});

test('a step may bind what its scopes declare, outward, an inner name hiding an outer one, and nothing a sibling declares', () => {
  const model = studyModel(`${HEAD}Study:
  type: Process
  properties:
    Study_n: { name: n }
    Study_arm: { name: arm }
  flowElements:
    Loop:
      type: SubProcess
      properties:
        Loop_n: { name: n }
      flowElements:
        Step: { type: Task }
    Prepare:
      type: SubProcess
      properties:
        Prepare_features: { name: features }
`);

  expect(getPropertiesInScope(model, model.get('Step')!).map((p) => `${p.name} from ${p.ownerId}`)).toEqual(['n from Loop', 'arm from Study']);
});

test('the study declares data stores at its root, and a data store reference shows one by name or declares it', async () => {
  const study = await studyOf(`S:
  type: Process
  flowElements:
    Ref: { type: DataStoreReference }
`);
  const update = (edit: ListEdit) => editDataStores(study, edit);
  const show = (name: string) => setDataStore(study, 'Ref', name);
  const stores = () => getDataStores(study.model).map(({ id, name, itemType }) => `${id} ${name} ${itemType}`.trim());

  update({ action: 'add' });
  update({ action: 'rename', id: 'DataStore_1', name: 'tally' });
  update({ action: 'rename', id: 'DataStore_1', name: '_meta' });
  update({ action: 'retype', id: 'DataStore_1', itemType: 'integer' });
  expect(stores(), 'a `_` name is refused').toEqual(['DataStore_1 tally integer']);

  show('tally');
  expect(study.element('Ref')!.dataStoreRef, 'a store the study declares, by its name').toBe('DataStore_1');
  show('arm');
  expect([study.element('Ref')!.dataStoreRef, stores()], 'a name none has declares a store').toEqual(['DataStore_2', ['DataStore_1 tally integer', 'DataStore_2 arm']]);
  update({ action: 'remove', id: 'DataStore_2' });
  expect([study.element('Ref')!.dataStoreRef, stores()], 'its references then show none').toEqual([undefined, ['DataStore_1 tally integer']]);
});

test.describe('property names', () => {
  test('a rename to a `_`-prefixed name is refused; the previous name stays', async () => {
    const study = await studyOf('S:\n  type: Process\n  properties:\n    P1: { name: count }\n');
    const rename = (name: string) => editProperties(study, 'S', { action: 'rename', id: 'P1', name });

    rename('_prov');
    expect(study.element('P1')!.name).toBe('count');

    rename('total');
    expect(study.element('P1')!.name).toBe('total');
  });

  test('a new property takes an id no other scope holds', async () => {
    // The YAML keys elements by id, so two `Property_1` would leave one after a save or an undo.
    const study = await studyOf(`S:
  type: Process
  properties:
    Property_1: { name: count }
  flowElements:
    Battery: { type: SubProcess }
`);

    editProperties(study, 'Battery', { action: 'add' });
    expect(propertiesOf(study.element('Battery')!).map((p) => p.id)).toEqual(['Property_2']);
  });
});
