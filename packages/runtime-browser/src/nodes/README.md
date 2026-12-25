# Runner nodes

An element runner is one folder, `src/nodes/<kind>/`, whose `index.tsx` exports the screens it defines as `nodes`; the page finds it there, and no other file changes.

A plugin's own sits in `plugins/<name>/browser/`: the module its `SKILL.md` names as `runtimes.browser` exports the plugin's screens the same way, and what watches a run as `observers`. Importing a node module does nothing: what the page has is what the modules export.

1. Create `index.tsx` with the component and its definition.
2. Declare the job type by augmenting `JobsByType` from `@runner/jobs`.
3. Export `nodes`, a list of `defineNode({ type, match, toJob, Component, validateNode? })`.

`match` is `{ scheme: 'jspsych' }` (the step's `implementation` names it, whatever its type), `{ extensionType: 'studyflow:MyKind' }`, `{ bpmnType: 'bpmn:StartEvent' }` (one or a list), or `{ fallback: 'task' }`; a step takes the first that matches, in that order.

`toJob` gets the step as a `FlowNode`: its `element` as the study model holds it, the `model` it is in (for what it refers to by id), and the `parameters` wired into it. `attributeOf(node, name)` and `readString(node, name)` read an attribute, its schema entry's when the element does not hold it.

The component gets its `job`, `session.answer(value)` to give the step its result (`{Step.field}` reads it), `session.setVariable(name, value)` to publish what it collected, `session.record(step, record)` to keep what its tool records (a trial, say) in the run's record, `complete()` to advance, and `abort(reason)` to stop. For a last screen, `answers` says whether closing the page loses them, and `download()` gives them to the participant as a file.

A long screen (a task that boots an engine, an instrument with many items) sets `heavy: true`, and `?debug=1` shows a card naming it instead.

```tsx
// src/nodes/wait/index.tsx
import { useEffect } from 'react';
import { attributeOf, type FlowNode } from '@runner/flow';
import type { NodeProps } from '@runner/nodes/types';
import { defineNode } from '@runner/nodes/registry';

declare module '@runner/jobs' {
  interface JobsByType { wait: WaitJob; }
}

type WaitJob = { type: 'wait'; node: FlowNode; seconds: number };

function Wait({ job, complete }: NodeProps<WaitJob>) {
  useEffect(() => {
    const t = setTimeout(complete, job.seconds * 1000);
    return () => clearTimeout(t);
  }, [job.seconds, complete]);
  return <p>Waiting {job.seconds}s...</p>;
}

export const nodes = [defineNode({
  type: 'wait',
  match: { extensionType: 'studyflow:Wait' },
  toJob: (node) => ({ type: 'wait', node, seconds: Number(attributeOf(node, 'seconds')) || 0 }),
  Component: Wait,
})];
```

A timer catch event's screen is never handed its step: the walk waits for the time itself, and the screen shows the wait. Its job gets `until`, when the wait ends (ms since the epoch); `WaitPanel` (`@runner/nodes/WaitPanel`) draws a title, what the participant does meanwhile, and the time left.

The page drops a timer's screen when the time is up, so it calls neither `complete` nor `abort`. A catch event that waits for no timer has no screen.

A task whose band names a pool a program answers (a model, a bot) exchanges with that pool, and a page has no one to play it, so the study is refused. A screen that plays the pool itself says so with `playsBand: (node) => boolean` in its definition, and the exchange then happens inside the screen.

The behaverse plugin's screen plays the band for a model, which it asks at each trial, and for the build's own bot.

A screen is handed the Parameters wired into its step (`node.parameters`) and no other data input, so the page warns of any other data object a step reads along a data edge. A screen that reads one itself, from the model, names it with `reads: (node) => string[]`, the ids of those data objects.

The result a screen gives with `session.answer` is written along its step's data outputs, as the walk writes a runner's. A screen that gives one says so with `answers: true`; the page warns of a data output of any other screen's step, since nothing fills it.

The run's record, which the participant downloads, keeps a result only where a data output writes it to a property or a data store. It keeps everything given to `session.record`, so a screen records each trial as it ends: a step with no data output, or one a timer cuts off, then loses none.

A page holds a result for the run and saves nothing, so it also warns of a data output kept at a `uri`.

A plugin that watches the runs themselves rather than playing a step (the behaverse plugin records them on its data server) exports `observers`, a list of `RunObserver` (`@runner/observers`), from the same module.

An observer's `start` is told the study and who takes it once the checks pass. It returns an object, which may name the run, for a run it records, and nothing for any other, which it then hears no more of. `finish` is told how the run ended and returns whether every answer of the run was sent: if not, the last screen asks the participant to download them. `session.getVariables()` holds only the last value of each of the study's variables, and `session.getLeftOut()` names the steps with an answer it lacks, a step cut off with trials recorded among them. `close` lets go of what `start` took; `toggle` puts a switch beside the runner's log.
