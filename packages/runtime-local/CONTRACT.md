# The local runtime

The runtime behind `studyflow run --runtime local`. `src/run.ts` hosts the walk (`packages/core/src/engine`, the one
engine every runtime hosts) inside the `studyflow` CLI. It never executes an element itself: each plugin's `runtimes.local` command is started once for the run, in that
plugin's folder, asked which elements it takes, and then handed each as the walk reaches it (two at once when two pools, or two paths of
one pool, reach theirs together); the contract is below. How the walk
goes (messages, repeats, timers, what a re-run skips) is in [WALK.md](WALK.md). `src/repository.ts` keeps the run repository, and
`src/stamps.ts` the records on the study, in the vocabulary of the studyflow plugin's `prov.moddle.yaml`.

## Partial runners

A partial runner is a program in any language that claims certain elements and executes them. [`plugins/shell/local.py`](../../plugins/shell/local.py) is a short working example, written with the Python SDK ([`python/runner.py`](python/runner.py)).

This contract is Studyflow's published language for the local runtime, and the whole interface to it: the walk coordinates, a runner executes, and nothing here depends on how a runner or the tool behind it works. A runner is its plugin's side of the boundary: it speaks these terms to the walk and its tool's own protocol to the tool.

**Discovery.** `studyflow run --runtime local` starts every plugin's `runtimes.local` command in that plugin's folder (the checkout's `plugins/`, or `libexec/plugins` as installed, the plugins `studyflow plugin add` installed, plus any `STUDYFLOW_PLUGINS` directory), and any executable named `studyflow-<name>` on PATH. `--runner NAME=COMMAND` adds or replaces one for a single run. A command that is not on this machine claims nothing, and the run goes on without it.

**Protocol.** A runner is one process for the whole run. The walk speaks to it in [JSON-RPC 2.0](https://www.jsonrpc.org/specification) on its stdin and stdout, one message a line; this is version 3 of the contract. A message is strict JSON, which has no NaN or infinity: the Python SDK sends a non-finite number as null, since a line holding `NaN` is no message, and what it answered would be lost. A line on stdout that is no such message goes to the run log as it is; stderr stays on the terminal. `STUDYFLOW_RUN_PID` in the environment is the walk's pid, for anything a runner leaves running to follow, and the SDK's folder (`python/` here, `libexec/sdk` as installed) is first on `PYTHONPATH`.

What the walk sends:

| Method | Params | Answer |
| --- | --- | --- |
| `initialize` | `protocol` (3), `plan` (the path of `plan.json`), `run`: `dir` (the run directory) and `cache` (its `.cache/`) | `protocol`, `elements` (the ids it will run), `live` (default true). An error stops the run before its first step: what the runner lacks (a build, a device), in its own words; so does no answer within `--start-timeout SECONDS` (600 by default, as a first `uv run` installs the runner's packages). |
| `execute` | `element`, `values` (the run's values: each element's by its id, a data store's under its id and each reference's to it, the state tree under `state`), `attributes` (the element's attributes, and those of the type that types it, with their placeholders resolved), and `message` when the element is a pool the runner plays, with `conversation` when that pool remembers | What it hands back (below). An error (`code` 1, or 2 when it was cancelled; `message`) fails the step; its `data` is what it had handed back by then, which is kept. |
| `message` | `element`, `handoff`, `message` | None (a notification): a message along a flow into an element it is running; `handoff` is the id of that hand-off's `execute` request. |
| `cancel` | `element`, `handoff` | None: stop this hand-off, and answer its `execute` with an error. |
| `shutdown` | | `{}`, then it exits. |

What a runner sends:

| Method | Params | Answer |
| --- | --- | --- |
| `message` | `element`, `handoff`, `flow`, `content`, `id`?, `inReplyTo`? | None: a message along a flow of the element it is running, from the hand-off whose `execute` request has the id `handoff`. |
| `log` | `text`, `element`? | None: a line for the run log. |
| `prompt` | `element`, `text`, `default` | What the person at the walk's terminal typed, or `default` when there is no terminal. |

Live elements run every time and never replay. `live: false` marks them replayable, so a re-run skips or reuses them as it does the walk's own records (the python plugin answers this way). A skip gives back only what such an element wrote into the state along its data edges, so one that writes it otherwise stays live. A re-run compares only what the plan says it reads (its data edges, and what its attributes, `additionalArguments` and conditions name), so one that reads the run's values otherwise stays live too. End events can be claimed too, and are handed over as the walk reaches them, so a runner can fold what it started. A runner that claims nothing is shut down at once; a walk refuses a runner that speaks another `protocol`.

Hand-offs may overlap: two pools walked at once, two paths of one pool after a split, or two instances of a pool walking at once (`studyflow run --concurrency`), may each be in the same runner, two of them running one element. A runner keeps each hand-off's state apart and names its messages by `handoff`; what it keeps across hand-offs (a conversation) it keys by what the walk names (`conversation.id`). A hand-off is cancelled when a timer at a boundary event ends its activity, when another path of its scope fails or ends the scope, when a pool it asked could not answer (its step then fails with the pool's failure), or when it outlasts `--step-timeout SECONDS` (its step then fails). A runner that has not answered a second after `cancel` has its process ended, and is started again for its next hand-off; so a runner answers at once, and work that cannot stop midway finishes behind the answer (the SDK's `unless_cancelled`). After `shutdown` it has two seconds to let go of what it holds and exit, or its process is ended.

What a runner leaves in the run directory is committed at the next checkpoint (in a run that keeps its data out of the history, `--data-outside-history`, its SHA-256 is, in `data.sha256`), while `.cache/` is never committed and is removed when the run ends (`--debug` keeps it, and leaves in it the run's values after each element, `<id>.state.json`).

**What comes back.** A runner says what it binds; nothing is read off a changed copy of the values.

- `result`: the step's result, bound under its element's id, so `{Play.trials}` reads it. For a pool, it is the answer to the message. At a gateway the runner samples for, it is the bindings its conditions read.
- `values`: values later steps read, by the id each is bound under, usually a data edge's target. One bound under a declared property's id lands in that property (`state.<scope>.<name>`), and one under a data store reference's id, or the store's, in the store (`state.<store>`). A data edge into a property or a data store reference the runner binds nothing under, the walk writes from `result` itself, narrowed by the edge's `transformation` (FEEL over `result` and the names in scope), so the study's state is set the same way whichever runner ran the step; a data object stays the runner's to fill.
- `state`: properties it wrote, scope by scope (`{"Session": {"count": 3}}`), and a data store's value under its id; `_meta` is the walk's.
- `record`: what it ran with (a package version, a model digest, the request as sent). It is merged into the step's record entry, the walk's own keys standing, and is never a value later steps read.
- `durationMs`.
- `noReply`: `true` from a pool's runner that leaves the message unanswered, as a participant who never replies would. Nothing goes back, and the step that asked waits on, until a boundary event of an activity around it ends the wait (a timer: the subject who never came back), or nothing else can happen and the run fails as stuck.
- `errorCode`, in the `data` of a failure: the BPMN error the step throws. An error boundary event that names an error of that `errorCode`, on the step or an activity around it, catches the failure, as one naming no error catches any. With the SDK, a step raises `BpmnError(code)`.

Placeholders resolve by the rule in [docs/reference.qmd](../../docs/reference.qmd#placeholders): `state` from its root, then the nearest scope outward, then an element's result by id or name. The walk resolves them in the element's attributes as it hands it over (`attributes`): an attribute that is one placeholder alone is what it cites, as held, any other has each placeholder that resolves filled in (a text as it is, anything else as its JSON: `true`, `[1,2]`), and one that resolves to nothing stays as written. The plan keeps every attribute as written, and a runner that resolves more (the text of a message, a placeholder citing a table it loads) follows the same rule; the SDK's `resolve`, `fill` and `read` do.

**Messages.** A claimed element's runner does its own exchange while it runs: what it sends (`message`) goes along the flow it names, and each message along a flow into the element is passed on to it, including any that were waiting when it started. A step with no message flow of its own exchanges along the nearest enclosing sub-process's, else along its pool's. A participant with no process is a pool a runner may claim: each message sent to it is one `execute` of that participant, with the message as `message`; the `result` is the answer, and it goes back along the pool's flow to the sender, or to the sender's pool. A hand-off that fails answers nothing: the pool's record keeps the error, and the step that asked fails with it, carrying the `errorCode` the pool's runner gave, so an error boundary event on that step, or on an activity around it, catches the failure. A step a runner is running is told `cancel` first, and what it had handed back is kept. A pool whose actor's `memory` is `conversation` remembers: each message comes with `conversation`, `{"id", "turn"}`, one per instance of the pool asking and the number of its exchanges before this one (a failed one is none). What was said is the runner's to keep and send along; a `turn` it holds no record of means it was started again, and it fails the hand-off rather than answer without it. Under `memory: window` the `conversation` also says `window`, how many of the latest exchanges the runner sends along, beside those that carried a step's instructions (a prompt delivered once); it keeps the rest, and sends none of it. A conversation lasts the run. Every message to such a pool, whatever it remembers, also comes with `asker`, `{"id", "n", "step"}`: the instance of the pool asking (named as its conversation would be), how many messages it had sent the pool before this one, and the step whose exchange sent it, so a runner that draws can key its draw by the participant, the step and the trial rather than by a message id a task may mint at random. The rest of how messages travel is in [WALK.md](WALK.md#messages).

**The SDK.** [`runner.py`](python/runner.py) speaks all of this for a runner written in Python, which is then two functions:

```python
import sys
from runner import serve

def claims(plan):   # the ids it takes; or {"elements": [...], "live": False}
    return [eid for eid, e in plan["elements"].items() if e["attributes"].get("implementation", "").startswith("echo://")]

def execute(step):  # one hand-off: what it returns is the result, and raising fails the step
    return step.attributes["implementation"].removeprefix("echo://")  # its {placeholders} are filled in

if __name__ == "__main__":
    sys.exit(serve(claims, execute))
```

`step` carries the hand-off: `id`, `element`, `attributes`, `plan`, `values`, `message`, `conversation`, `asker`, `options`, `seed`, `run_dir` and `cache`; `bind(id, value)`, `write(scope, name, value)` and `note(**record)` for what goes back, and `no_reply()` for a message to a pool it leaves unanswered; `resolve(path)`, `fill(text)` and `read(text)` for placeholders; `send`, `receive` and `ask` for messages; `prompt(text, default)` for the person; `cancelled`, which a long step checks (a `receive` raises `Cancelled`), and `unless_cancelled(work)` for work that cannot stop midway (a robot's move, a model's request): a cancel is answered at once, and the work finishes behind the answer. What the runner prints goes to the run log, unless it serves with `terminal=True`, for a runner a person sits at. One hand-off at a time runs on the process's main thread, and one that overlaps it on a thread of its own.

Two modules beside it serve a runner whose steps exchange messages with an actor, or whose tool runs in a browser (the `behaverse` and `jspsych` plugins use both, so a study's tasks in either share one actor, one trial schema and one shape of result). [`exchange.py`](python/exchange.py) works out for a step what this contract says of messages: the flows it talks along and the partner at their other end, the data inputs that ride with each message, the option an answer names ([`replies.json`](python/replies.json) holds the cases), where the step's records go, and the `context` each record carries (the subject, and the properties the dataset's schema names). [`chromium.py`](python/chromium.py) finds a Chromium for a page the runner serves, and closes it with the page.

**The plan.** `plan.json` is a digest of the study, written once per run. A runner never opens the diagram.

- `study`: `id`, `name`, `seed`, `dependencies`. A runner launched as a `uv` script gets the study's dependencies installed (`uv run --with <each>`), so its own inline metadata lists only what the runner itself imports.
- `sources`: directories a boundary input may be staged from.
- `elements`, by id: the BPMN `type`, `name`, `attributes` (local names, as written), `extensions` (namespace, type, attributes, child text), `additionalArguments` (the text of a YAML mapping), `ioSlots`, `inputs` and `outputs` (data associations with their `transformation`), `participants` (a choreography task's bands, in order; `initiatingParticipantRef` is among its attributes), `parent`, the container, and `parameters`, the `studyflow:Parameters` wired into the element, merged (present only when one is). Mappings merge key by key, and a value two of them set stops the run before it starts, since nothing drawn orders the wires. A key naming an XML attribute the element's extension type declares (its schema, inherited ones included) is not in `parameters`: it is written into that extension's `attributes`, as the text of one value, so a runner reads an `instrument` the wires set where it reads any other. Wired into a sub-process, the rest are read-only properties of it: they are in `state.<sub-process>` for the steps inside, and a runner that hands one back changed fails the step. Pool participants and message flows (`sourceRef`, `targetRef`, `messageRef`) are elements too, with the messages (`itemRef`) and item definitions (`structureRef`) they lead to, and so are the data stores (`name`, `value`) that data store references name (`dataStoreRef`) and the errors (`errorCode`) that error events name (`errorRef`). Every pool with a process is walked at once, and so is each path a split starts. A process a call activity calls, which no pool depicts, is listed under `called`: its elements are the plan's, and it is walked where it is called, never as a pool.
- A choreography task a plugin types (a cognitive task, a questionnaire) whose band names a pool a program answers (a participant with no process typed as a `studyflow:Actor`, or a kind of one, that is no `human` or names its `implementation`), and that has no message flow of its own, exchanges with that pool as a pair of message flows would carry it: the plan holds them, `<task>_to_<pool>` and `<pool>_to_<task>`, each with `sourceRef`, `targetRef` and `band` (the task's id), and names no message on them. They are the task's own, so they outrank the flows it would inherit from its sub-process or pool, and a runner exchanges along them as along any other. A task with message flows of its own exchanges along those, whatever its band names.
- `names`: element ids to the names a placeholder may cite (`{Play.trials}`), one element each. A name two elements share, or one that is also an id, binds nothing.
- Nothing is inferred: an attribute the diagram omits is absent, and its default is the runner's to know.

**Return data, not policy.** A runner returns counts, never a threshold or a choice of which trials matter. The study draws the rule: a data edge writes `unanswered` from the result, and a condition reads it.

**Not there yet.** The participant and session ([#108](https://github.com/behaverse/studyflow-modeler/issues/108)), a version and a JSON Schema for `plan.json` ([#107](https://github.com/behaverse/studyflow-modeler/issues/107)), resuming inside an interrupted element ([#110](https://github.com/behaverse/studyflow-modeler/issues/110)), and questionnaires, instructions and consent in local runs ([#109](https://github.com/behaverse/studyflow-modeler/issues/109)).
