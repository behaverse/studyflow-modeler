import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { FUNCTIONS, evaluateFeel, namesAt } from '@core/expression/feel';

/** [expression, context, value | {error: true}]: the rows packages/runtime-local/python/feel.py must agree with too (test_feel.py). */
const rows: [string, Record<string, unknown>, unknown][] = JSON.parse(
  readFileSync(path.join(process.cwd(), 'tests/fixtures/feel.json'), 'utf8'),
);

test('FEEL evaluates each fixture row as the local runtime does', () => {
  for (const [expression, context, expected] of rows) {
    const { value, error } = evaluateFeel(expression, context);
    if (expected && typeof expected === 'object' && !Array.isArray(expected) && 'error' in expected) {
      expect(error, expression).toBeTruthy();
    } else {
      expect(error, expression).toBeUndefined();
      expect(value, expression).toEqual(expected);
    }
  }
});

test('an expression says where it reads each name: with its path and a citation\'s braces, never a function or a key', () => {
  const at = (text: string) => namesAt(text).map(({ name, from, to }) => [name, text.slice(from, to)]);
  expect(at('congruency_test.pvalue < alpha')).toEqual([['congruency_test', 'congruency_test.pvalue'], ['alpha', 'alpha']]);
  expect(at('count(xs[item > 1]) > n')).toEqual([['xs', 'xs'], ['item', 'item'], ['n', 'n']]);
  expect(at('{statistic: result.T[1]}')).toEqual([['result', 'result.T']]);
  expect(at('{Play.trials} > 3 and { done }')).toEqual([['Play', '{Play.trials}'], ['done', '{ done }']]);
});

test('the docs name every function a study may call', () => {
  const reference = readFileSync(path.join(process.cwd(), 'docs/reference.qmd'), 'utf8');
  const expressions = reference.slice(reference.indexOf('## Expressions'), reference.indexOf('# Running a study'));
  expect([...FUNCTIONS].filter((name) => !expressions.includes(`\`${name}`))).toEqual([]);
});
