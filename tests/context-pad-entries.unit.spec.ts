import { test, expect } from '@playwright/test';

import {
  contextPadEntries,
  padGroups,
  END_EVENT_APPEND,
  TEXT_ANNOTATION_APPEND,
  type ContextPadAction,
  type ContextPadContext,
} from '@modeler/features/contextPad/entries';

/** An entry offered where its rules refuse it does nothing, and a drifting order re-flows the pad: both fail without an error. */

/** Everything refused, widened per case. */
function context(overrides: Partial<ContextPadContext> = {}): ContextPadContext {
  return {
    count: 1,
    isShape: true,
    canAppend: false,
    // Connect follows append unless a case pulls them apart: a data shape starts an edge but takes no successor.
    canConnect: overrides.canAppend ?? false,
    canAnnotate: false,
    canReplace: false,
    isChoreographyTask: false,
    ...overrides,
  };
}

const actionsOf = (ctx: ContextPadContext): ContextPadAction[] =>
  contextPadEntries(ctx).map((entry) => entry.action);

test('the entries a selection gets, a group after another: what adds to it, connects it, changes it, and Delete', () => {
  // The order is the layout: three entries to a row, a rule between two groups.
  const add: ContextPadAction[] = ['append.end-event', 'append.text-annotation', 'append'];
  const task = (...more: ContextPadAction[]): ContextPadAction[] => [...add, 'connect', 'replace', 'set-color', ...more, 'delete'];
  const CASES: [label: string, ctx: ContextPadContext, actions: ContextPadAction[]][] = [
    ['a task', context({ canAppend: true, canAnnotate: true, canReplace: true }), task()],
    // A container with contents or a pool appends but is not replaceable; the two gates are apart.
    ['something that appends but cannot be retyped', context({ canAppend: true, canAnnotate: true }), [...add, 'connect', 'set-color', 'delete']],
    // Nothing may follow an end event, but a note hangs off it and it can be retyped.
    ['an end event', context({ canAnnotate: true, canReplace: true }), ['append.text-annotation', 'replace', 'set-color', 'delete']],
    ['an end event that cannot be retyped', context({ canAnnotate: true }), ['append.text-annotation', 'set-color', 'delete']],
    // A data input association may start at a data shape, so it gets connect but no successor.
    ['a data shape', context({ canConnect: true }), ['connect', 'set-color', 'delete']],
    ['a multi-selection: only what means something for a set', context({ count: 2, canAppend: true, canAnnotate: true }), ['set-color', 'delete']],
    // A note may hang off a flow; the shape test withholds the wrench even where the rule allows it.
    ['a connection', context({ isShape: false, isConnection: true, canAnnotate: true, canReplace: true }), ['append.text-annotation', 'set-color', 'flow.reroute', 'delete']],
    ['a connection the rules give no note', context({ isShape: false, isConnection: true }), ['set-color', 'flow.reroute', 'delete']],
    ['a flow whose source takes a default', context({ isShape: false, isConnection: true, canToggleDefault: true }), ['set-color', 'flow.toggle-default', 'flow.reroute', 'delete']],
    ['several connections: no re-route, which acts on one', context({ count: 2, isShape: false, isConnection: true }), ['set-color', 'delete']],
    ['a choreography task: the swap, last of its changes', context({ canAppend: true, canAnnotate: true, canReplace: true, isChoreographyTask: true }), task('choreography.swap-initiator')],
    ['several choreography tasks: no swap, which acts on one', context({ count: 3, isChoreographyTask: true }), ['set-color', 'delete']],
    ['an expandable container: the toggle and the trip in, last of its changes', context({ canAppend: true, canAnnotate: true, canReplace: true, isExpandable: true, hasPlane: true }), task('expand.toggle', 'drilldown')],
    // A pool is drawn open or closed, but has no plane of its own to open.
    ['a pool: the toggle, no trip in', context({ canConnect: true, isExpandable: true }), ['connect', 'set-color', 'expand.toggle', 'delete']],
    ['a plain task: no toggle', context({ canAppend: true }), ['append.end-event', 'append', 'connect', 'set-color', 'delete']],
    ['several containers: no toggle', context({ count: 2, isExpandable: true }), ['set-color', 'delete']],
    // A caption is neither shape nor connection, so the append gates are not even asked.
    ['a caption', context({ isShape: false }), ['set-color', 'delete']],
    ['a caption, whatever the append gates say', context({ isShape: false, canAppend: true, canAnnotate: true }), ['set-color', 'delete']],
  ];
  for (const [label, ctx, actions] of CASES) expect(actionsOf(ctx), label).toEqual(actions);

  // A group is listed whole and once, in the one order, so a rule between two of them parts the pad into at most four.
  const parted = (ctx: ContextPadContext) => padGroups(contextPadEntries(ctx)).map(({ group, entries }) => `${group} ${entries.length}`);
  expect(parted(context({ canAppend: true, canAnnotate: true, canReplace: true }))).toEqual(['add 3', 'connect 1', 'change 2', 'delete 1']);
  expect(parted(context({ count: 2 }))).toEqual(['change 1', 'delete 1']);
});

test('the two toggles say which way they will go', () => {
  const titleOf = (ctx: ContextPadContext, action: ContextPadAction): string | undefined =>
    contextPadEntries(ctx).find((entry) => entry.action === action)?.title;
  const flow = { isShape: false, isConnection: true, canToggleDefault: true };
  // The wording is the UI's; what is pinned is that each state's title names the way it goes, and the two differ.
  const CASES: [label: string, title: string | undefined, expected: RegExp][] = [
    ['a flow that is not the default', titleOf(context(flow), 'flow.toggle-default'), /^(?!un)set.*default/i],
    ['the default flow', titleOf(context({ ...flow, isDefault: true }), 'flow.toggle-default'), /unset.*default/i],
    ['a collapsed container', titleOf(context({ isExpandable: true, isExpanded: false }), 'expand.toggle'), /expand/i],
    ['an expanded container', titleOf(context({ isExpandable: true, isExpanded: true }), 'expand.toggle'), /collapse/i],
  ];
  for (const [label, title, expected] of CASES) expect(title, label).toMatch(expected);
});

test('exactly the two fixed-successor entries carry an append, and it is the one they commit', () => {
  const entries = contextPadEntries(context({ canAppend: true, canAnnotate: true }));
  const withAppend = entries.filter((entry) => entry.append);

  // `append` opens a menu: it has no single successor to ghost, and a ghost must match the commit.
  expect(withAppend.map((entry) => entry.action)).toEqual([
    'append.end-event',
    'append.text-annotation',
  ]);
  expect(withAppend[0].append).toEqual(END_EVENT_APPEND);
  expect(withAppend[1].append).toEqual(TEXT_ANNOTATION_APPEND);
});
