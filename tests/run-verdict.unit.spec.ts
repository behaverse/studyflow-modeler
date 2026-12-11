import { expect, test } from '@playwright/test';

import type { Issue } from '@core/checks';
import { concernsOf, refusalsOf, waitsFor, type Verdict } from '@modeler/features/run/verdict';

const said = (answer: Partial<Verdict>): Verdict => ({ revision: 1, unbound: [], issues: [], ...answer });
const error = (message: string, elementId?: string): Issue => ({ severity: 'error', elementId, message });
const warning = (message: string, elementId?: string): Issue => ({ severity: 'warning', elementId, message });

/** Each row: what the runner said of the study, then what stops Run, and the values Run asks for first. */
const REFUSALS: [situation: string, verdict: Verdict | null, stops: string[], asksFor: string[]][] = [
  ['a runner that has not answered stops nothing', null, [], []],
  ['a study it would start', said({}), [], []],
  ['a warning stops no run', said({ issues: [warning('No screen for this step.', 'Wake')] }), [], []],
  ['each error of its checks', said({ issues: [error('No one plays this pool.', 'Msg_1'), warning('No screen.'), error('A screen sends no message.', 'Msg_2')] }),
    ['No one plays this pool.', 'A screen sends no message.'], []],
  ['a name nothing binds stops nothing: Run asks for its value', said({ unbound: ['task', 'arm'] }), [], ['task', 'arm']],
];

test('Run is stopped by each error of the runner\'s checks, and asks for the values of the names nothing binds', () => {
  for (const [situation, verdict, stops, asksFor] of REFUSALS) {
    expect(refusalsOf(verdict).map((issue) => issue.message), situation).toEqual(stops);
    expect(waitsFor(verdict), situation).toEqual(asksFor);
  }
});

test('Run asks about the plan\'s problems, then what the runner warns of beyond them, each once', () => {
  const noEnd = error('Read leads nowhere: no end event.', 'Read');
  const noCode = warning('The end event hands no completion code.', 'End');
  const noScreen = warning('This runtime has no screen for this step.', 'Wake');
  // The runner applies some of the plan's checks itself, so what both say is asked about once; what it refuses is not a
  // question, and is left to the refusals.
  const verdict = said({ issues: [noCode, noScreen, error('No one plays this pool.', 'Msg_1')] });
  expect(concernsOf([noEnd, noCode], verdict)).toEqual([noEnd, noCode, noScreen]);
  expect(concernsOf([noEnd], null)).toEqual([noEnd]);
  // A problem of the plan's the runner refuses is no question either: the card lists it once, among the refusals.
  expect(concernsOf([noEnd, noCode], said({ issues: [{ ...noEnd }] }))).toEqual([noCode]);
});
