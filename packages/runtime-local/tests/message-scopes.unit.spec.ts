import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { Graph, type Plan, type PlanElement } from '@core/engine';

/** python/test_exchange.py holds the SDK's `talking_scope` to the same rows. */

type Row = [string, Record<string, Partial<PlanElement>>, string, string];
const rows: Row[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/message-scopes.json'), 'utf8'));

const planOf = (elements: Row[1]): Plan => ({
  protocol: 0, options: {}, study: { id: null, name: null, seed: null, dependencies: [] }, sources: [], names: {}, processes: [],
  elements: Object.fromEntries(Object.entries(elements).map(([id, element]) => [id, {
    id, name: null, attributes: {}, extensions: [], additionalArguments: null, ioSlots: {}, inputs: [], outputs: [], participants: [], ...element,
  } as PlanElement])),
});

for (const [name, elements, step, scope] of rows) {
  test(`message scope: ${name}`, () => {
    expect(new Graph(planOf(elements)).messageScope(step)).toBe(scope);
  });
}
