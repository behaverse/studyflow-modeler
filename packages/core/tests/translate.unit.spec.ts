import { expect, test } from '@playwright/test';

import { languageOf, translate, type Messages } from '@core/translate';

const EN: Messages = {
  'Saved': 'Saved',
  'Last saved {when}': 'Last saved {when}',
  '{count} changes_one': '{count} change',
  '{count} changes_other': '{count} changes',
  'Nothing recorded for {scope} yet.': 'Nothing recorded for {scope} yet.',
  '{share:%} of the runs failed': '{share:%} of the runs failed',
};
const PL: Messages = {
  'Saved': 'Zapisano',
  '{count} changes_one': '{count} zmiana',
  '{count} changes_few': '{count} zmiany',
  '{count} changes_many': '{count} zmian',
};

const ROWS: [string, readonly Messages[], string, string, Record<string, unknown> | undefined, unknown][] = [
  ['a text, as written', [EN], 'en', 'Saved', undefined, 'Saved'],
  ['a value, written into its name', [EN], 'en', 'Last saved {when}', { when: 'today' }, 'Last saved today'],
  ['one of a count\'s forms, by English\'s rules', [EN], 'en', '{count} changes', { count: 1 }, '1 change'],
  ['the other form', [EN], 'en', '{count} changes', { count: 3 }, '3 changes'],
  ['a form only another language has, by its rules', [PL, EN], 'pl', '{count} changes', { count: 3 }, '3 zmiany'],
  ['a translated text', [PL, EN], 'pl', 'Saved', undefined, 'Zapisano'],
  ['a text a translation lacks, in English', [PL, EN], 'pl', 'Last saved {when}', { when: 'dziś' }, 'Last saved dziś'],
  ['a value that is not text, in its place among the parts', [EN], 'en', 'Nothing recorded for {scope} yet.', { scope: { element: 'code' } }, ['Nothing recorded for ', { element: 'code' }, ' yet.']],
  ['a name no value fills, as written', [EN], 'en', 'Last saved {when}', {}, 'Last saved {when}'],
  ['a text no language has, as itself', [EN], 'en', 'Nothing here', undefined, 'Nothing here'],
  ['a number after `:%`, as a percentage, as a view draws a study\'s', [EN], 'en', '{share:%} of the runs failed', { share: 0.07 }, '7% of the runs failed'],
];

for (const [title, languages, locale, key, values, expected] of ROWS) {
  test(`translate: ${title}`, () => {
    expect(translate(languages, locale, key, values)).toEqual(expected);
  });
}

test('a browser\'s language is the first of its languages there is a file for, else English', () => {
  expect(languageOf(['fr-CA', 'de', 'en'], ['en', 'de'])).toBe('de');
  expect(languageOf(['ja'], ['en', 'de'])).toBe('en');
});
