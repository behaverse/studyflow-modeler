# @behaverse/studyflow-runtime-local

The local runtime: `studyflow run` hosts the walk on this machine (`src/run.ts`), and each plugin's runner executes the elements it claims.
What a runner is told and hands back is [CONTRACT.md](CONTRACT.md), how the walk goes is [WALK.md](WALK.md), and `python/` is the SDK a runner in Python is written with.

## A run's record in other standards

A run's one record is `events.jsonl` (`packages/core/src/engine/record.ts`); `studyflow prov`, `crate` and `ocel` write it in three standards.
Each names a run `urn:studyflow:run:<id>:<started>`, as a repository redoes a run under one id, and an element `<plan>#<id>`, the plan named by its protocol digest.

### W3C PROV-O (`src/w3c.ts`)

The `prov:` records a run writes into the study are Studyflow's own vocabulary (`https://w3id.org/studyflow/prov`); this is their W3C form, in Turtle.

- A run is a `prov:Activity`, associated with who ran it and the tool, under the study as its `prov:Plan`.
- Each step that ran, event passed, gateway decided or answer a pool gave is a `prov:Activity` part of the run, whose plan is its element; a step reused from an earlier run is influenced by that run.
- Each value written, message sent and file made is a `prov:Entity` the run generated, and each file staged in one it used.
- What PROV has no term for keeps a Studyflow term (`sf:`): a step's status, the flow a gateway took or a message went along, the property or data store a value was written to.
- The counts are the study's state, not provenance, and are left out.

### Workflow Run RO-Crate (`src/rocrate.ts`)

`ro-crate-metadata.json` describes a folder holding the study as run, its record and log, and the files its steps made and were given (Workflow Run Crate 0.6, on RO-Crate 1.3).

- The study is the crate's main entity, a `ComputationalWorkflow` in the Studyflow language, identified by the protocol digest its last run recorded.
- A data element whose file a run made is one of its outputs, and one whose file was staged in one of its inputs: a `FormalParameter` named by the element's id.
- Each run is a `CreateAction`: its instrument the study, its agent who ran it, its object the files staged in, its result the files it made, each an example of its element's parameter.
- A file several runs made is the result of the last, as the crate holds it as that run left it.
- The record and the log are the engine's traces, about the runs.
- The profile has no place for the engine that ran a workflow, so a run's description names the tool, the seed and the protocol.

### OCEL 2.0 (`src/ocel.ts`)

An object-centric event log in OCEL 2.0's JSON, which process-mining tools read (PM4Py's `read_ocel2_json`).
Flattened on `participant`, it follows one participant through the study, and replays on the study as BPMN XML.

- Each step that ran, failed or was reused, event passed and gateway decided is an event typed by the element's name (its id without one), with the element's id and the step's record entry as attributes.
- The run's start and end, each message sent, each answer a pool gave and each file made or staged are events typed as the record names them: `started`, `finished`, `sent`, `answered`, `created`, `imported`.
- The objects are the run, each participant (one instance of a pool of several), each task that ran, each actor that answered, and each dataset made or staged.
- Every event concerns its run, and as the case may be its participant, task, actor and datasets, each relationship qualified by the object's type.
- An event's id is its line in the record, and times are UTC.
- The counts, a pool's instances and the values written are the study's state, not events, and are left out.
