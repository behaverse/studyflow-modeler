import { expect, test } from '@playwright/test';

import { cell } from '@modeler/app/cell';

test('a cell tells its followers of each change, and of nothing else', () => {
  const shown = cell<string | undefined>(undefined);
  const heard: (string | undefined)[] = [];
  const stop = shown.subscribe(() => heard.push(shown.get()));

  shown.set('schedule');
  shown.set('schedule');
  shown.set(undefined);
  stop();
  shown.set('checklist');

  expect(heard, 'the value it already has is no change, and a follower that stopped hears no more').toEqual(['schedule', undefined]);
  expect(shown.get()).toBe('checklist');
});
