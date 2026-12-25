# @behaverse/studyflow-core

The studyflow model, with no UI: the study model and its files, the checks on it, the schema language, and the walk. The modeler, the canvas, the browser runner, the CLI and several plugins import it as TypeScript source (`@core/*`). It imports no React and no bpmn-js; ESLint keeps it that way.

| Path | What |
| --- | --- |
| `model/` | The study model: a study as plain data (`types.ts`), read through `StudyModel` (`index.ts`) by the metamodel its schemas make (`metamodel.ts`, `packages.ts`). `yaml/` reads and writes the `.studyflow.yaml` file, with the reversible short forms of `spelling.ts` and `names.ts`, and says why a YAML text is no mapping (`mistake.ts`); `writtenStudy` is the study as its file holds it, which the BPMN XML is built from too. |
| `document/` | The study's files beyond its YAML, and the one place moddle is used. `bpmn.ts` reads BPMN XML by turning moddle's tree into the YAML's long form (`serialize.ts`), and writes it from `writtenStudy` (`deserialize.ts`). `digest.ts` is the protocol digest a run records as its `plan`; `png.ts`, `svg.ts` and `tiff.ts` embed a study in a picture and read it back. |
| `checks/` | What `studyflow validate` checks beyond reading a file, one check per file, over the control flow `graph.ts` reads; `studyflow run` applies the plan checks before it starts a study. The CLI reads the bytes `materials.ts` checks. `tests/fault-library.unit.spec.ts` is the table of faults they catch and miss. |
| `notation/` | The schema language: a plugin's `*.moddle.yaml` lowered to a moddle package (`moddlePackage.ts`), and compiled into a `TypeCatalog` (`query.ts`) that the metamodel built from the same schemas holds (`metamodel.catalog`). `loader.ts` finds the plugins through Vite's `import.meta.glob`, so it runs only in a Vite build; `tests/schemas.ts` at the repo root is its Node twin. |
| `element/` | What a type's attributes are (their specs, a schema type's defaults) and the type names a data association and an event definition go by. Where an attribute lives, on the element or on its schema entry, is `StudyModel`'s (`attribute`, `setAttribute`), by the table in [plugins/SCHEMAS.md](../../plugins/SCHEMAS.md#attribute-precedence). |
| `storage.ts` | The `localStorage` keys the modeler and the browser runner share, and the diagram hand-off from one to the other. It is the only code here that touches a browser API, and it checks for it first. |
| `served.ts` | What the desktop app's server and the modeler agree on: the two lists the server serves beside the app (their names, what an entry holds, how many recent files there are), and the header a served file's time of change travels in. |
| `implementation.ts`, `naming.ts`, `constants.ts` | `<scheme>://ref@version` references; a qualified name's prefix and local name, taken apart here alone; the names of the types the code names (`BPMN`, `BPMNDI`, `STUDYFLOW`, `PROV`), the type tables, and the MIME type of a study's text. |

```bash
npm run typecheck -w @behaverse/studyflow-core
npx playwright test --config playwright.unit.config.ts packages/core
```

The schemas it compiles are the plugins' `*.moddle.yaml` files ([plugins/SCHEMAS.md](../../plugins/SCHEMAS.md)). The file format is specified in [docs/format.qmd](../../docs/format.qmd), and `tests/studyflow-yaml.unit.spec.ts` here pins its spelling.

## The study model

A study is the `.studyflow.yaml` file's own structure with nothing left implicit: the file is its direct spelling, and the BPMN XML a projection of it.

- An element is an object with its full `type` (`bpmn:Task`, `cognitive:Questionnaire`) and each property under its local name.
- A schema's typed element holds the schema's attributes beside its own, with no wrapper; the BPMN element it attaches to is its type's `meta.attachesTo`.
- What an element contains is a list of elements in file order (`flowElements`), never a map; a flow names its ends by id, as every other reference does.
- An expression or documentation is its text, and a YAML-typed attribute its mapping, where the file writes them so.
- The drawing is the `layout` map, by element id; the run state is `state`.

The metamodel says which key of an element is a reference, a list, an attribute or a child, and in which order a file writes them.

A picture carries a study's text: a PNG in an iTXt chunk keyed `application/vnd.studyflow+yaml`, with a private `stIm` chunk for each image pasted on its canvas; a TIFF in an XMP packet; an SVG as the BPMN XML in its `<metadata>`.

## What `validate` checks

`checks/` holds one check per file, and `studyflow validate` applies them all without running the study. An entry marked ⚠ is a warning, which fails only with `--strict`.

| About | Checks |
|:--|:--|
| the file | it parses; the sets it uses loaded; no unknown name; every id names one element |
| edges | a sequence flow joins two steps of its own process or sub-process; a data edge joins a data element to its step; a step reaches a property only inside its scope, and a data store only through a reference |
| data stores | no two share a name; none starts with `_`; no property hides one ⚠; each is drawn by a data store reference, and each such reference shows one ⚠ |
| paths | a process or sub-process with flows has a start and an end event, and every step lies on a path between them |
| loops | a loop has a `while`, a `maximum`, or an interrupting boundary event to end it |
| constructs a run does not read | no complex gateway that splits; no conditions on a parallel gateway's flows; no signal, escalation, compensation, link or cancel event |
| event-based gateways | each branch starts at an event a message, a timer or a condition makes happen |
| call activities | the process called is in the study ⚠, and is not one the call sits in |
| boundary events | an error boundary event is not marked non-interrupting ⚠ |
| parallel paths | no two steps on paths that run at once write the same value ⚠ |
| expressions | each is FEEL the runtimes run |
| exclusive gateways | conditions on one number do not overlap ⚠, and leave no value without a flow when there is no default |
| attributes | each value has its schema's type: an enumeration's value, a whole number, a number, true or false, a YAML mapping |
| entry and exit | `consentFormUri` is an address a page can fetch; an end event that hands a code has one |
| implementations | each names a scheme a loaded plugin runs ⚠ |
| labels | none writes as a number a value the file declares and its conditions read ⚠ |
| registered materials | each still holds the content its `digest` names |
| columns | each column a step reads from a schema-bound dataset is in that schema |
| BPMN | the XML is valid against the OMG's schema (with `xmllint`; ⚠ when the machine has none) |

It then **explores every way the study can go**, taking each decision as a free choice, and warns about a pool left waiting for a message no one sends, a parallel join one of whose tokens can never come, and a message nothing takes. This is soundness, in the sense of workflow nets, for the control flow. A condition that never holds is still the data's to show.

For a study that has **run**, it also checks that:

- the counts balance: every node was reached as often as its flows brought tokens in and took them out;
- the protocol is still the one the last run recorded, by its digest (`plan`);
- the state in the file matches the record, when `events.jsonl` sits beside it.
