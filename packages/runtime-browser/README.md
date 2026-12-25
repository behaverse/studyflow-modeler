# The browser runtime

The browser runner runs a study with a participant in front of it, one screen at a time: consent, a task, a message, and the screens plugins add (instructions and questionnaires from `cognitive`, Behaverse (Unity) tasks). Served at `/run/`.

It hosts the walk (`packages/core/src/engine`, the engine the local runtime hosts too) for one participant: a step one of its node modules has a screen for is handed to that screen, and the walk goes on when the screen is done.

A timer event is the walk's own: it waits for the time, and the page shows the wait meanwhile, the time left counting down.

The node modules under `src/nodes/` play the core vocabulary (start, end, task, message, choreography, timer); every plugin's `runtimes.browser` module exports its screens the same way, and the page loads them all once ([src/nodes/README.md](src/nodes/README.md)).

Pools talk as they do in a local run. A pool with no process whose actor is human (a pool that says no `actorType` is human) is the person at the page: each message the study sends it is a screen showing what it carries and the options it offers as buttons, and what the person answers is the reply.

A step with no screen of its own that exchanges messages is left to the walk, which sends and receives for it and fills its data edges.

What a page cannot carry, such as a flow to a pool no one in the page plays (a model, a device), is refused before the first screen, so the study is never walked as a different one: the local runtime carries it.

Before Run, the modeler asks `check.html`, in a hidden frame, whether a run of the study would reach its first screen.

The session keeps the run's record, the events a local run keeps in `events.jsonl`, in the page alone. A run closes on its end event's screen, or on the page's own when it stops, fails or meets no end event. Unless an observer sent every answer to a server, that last screen asks the participant to download the record before the page is closed, and a redirect waits for that. From the first answers until then, the browser asks before the page is closed or reloaded.

```bash
npm run dev     # from the repo root: http://localhost:5173/run/
```

`?diagram=` names what to run: a shipped demo (`behaverse`), a URL, or the id the modeler hands over. Every other query parameter binds a value into the study; `seed` fixes the gateway draws.

```text
run?diagram=behaverse&task=NB&timeline=XCIT_NB_01
run?diagram=https://example.org/study.studyflow&seed=42&participant=1
```

`participant` says which participant, 1-based, the session is: a random gateway draws for participant k what the k-th instance of the pool draws in a local run with the same seed. Where the draws go by that number, from a seed or by alternation, a link without it is refused, since it would put everybody in the same group.

`subject_id` (or `subjectId`, `participant_id`, `participantId`) names the run in the record.

`?debug=1` walks the study without mounting the long screens: each Behaverse task and questionnaire shows its name, instrument and timeline behind a Continue button. Everything cheap (start, instructions, gateways, the allocation draw) still runs for real, so the path through the study is the one a participant would take.

```text
run?diagram=https://example.org/p500.studyflow&participant=42&subject_id=P042&debug=1
```

Each screen is a node kind, one folder under `src/nodes/`; a plugin's own kind sits beside its schema (`plugins/behaverse/browser/`). Adding one: [src/nodes/README.md](src/nodes/README.md).
