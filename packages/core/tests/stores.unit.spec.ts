import { expect, test } from '@playwright/test';

import { checkStores } from '@core/checks/stores';
import { studyModel } from '@tests/schemas';

/** Each store drawn by a reference, unless `drawn` says otherwise. */
const study = (stores: string, property = 'arm', drawn = [...stores.matchAll(/^(\w+):\n  type: DataStore$/gm)].map(([, id]) => id)): string => `id: stores
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
${stores}
Study:
  type: Process
  name: Study
  properties:
    P_Arm:
      name: ${property}
  flowElements:
    Start: { type: StartEvent }
    Done: { type: EndEvent }
    F1: Start -> Done
${drawn.map((id) => `    Ref_${id}: { type: DataStoreReference${id ? `, dataStore: $${id}` : ''} }\n`).join('')}`;

const store = (id: string, name: string): string => `${id}:\n  type: DataStore\n  name: ${name}\n`;

test('each data store has a name of its own, which the runner does not reserve and no property of a process hides, and a reference shows it', () => {
  // Each issue as `<severity> <element id>: <message>`.
  const CASES: [label: string, text: string, issues: string[]][] = [
    ['stores of their own names', study(store('Tally', 'tally') + store('Seen', 'seen')), []],
    ['two stores of one name', study(store('Tally', 'tally') + store('Tally_2', 'tally')), [
      "error Tally_2: data stores \"Tally\" and \"Tally_2\" are both named 'tally', which then cites only one",
    ]],
    ['a store named as the runner names its own', study(store('Meta', '_meta')), [
      'error Meta: data store "_meta": a name starting with _ is the runner\'s',
    ]],
    ['a property of the process named as a store', study(store('Tally', 'tally'), 'tally'), [
      "warning Study: \"Study\" declares a property named 'tally', which hides data store \"Tally\" inside it: rename one",
    ]],
    ['a store drawn nowhere', study(store('Tally', 'tally'), 'arm', []), [
      'warning Tally: data store "tally" is drawn nowhere: draw a data store reference to it',
    ]],
    ['a reference that shows no store', study('', 'arm', ['']), [
      'warning Ref_: data store reference "Ref_" shows no data store: each stands for the one it names',
    ]],
  ];
  for (const [label, text, issues] of CASES) {
    expect(checkStores(studyModel(text)).map((issue) => `${issue.severity} ${issue.elementId}: ${issue.message}`), label).toEqual(issues);
  }
});
