# Working in this repo

Studyflow is a BPMN-based notation for experiments. It coordinates the tools a study uses (task engines, models, robots, scripts) and is built for none of them: each joins through a plugin. The canonical file is `.studyflow.yaml`, a lossless spelling of BPMN XML. An example ships as that file, never as a picture; the gallery draws its card itself.

## Commands

```bash
npm install
npm run dev                  # the modeler at http://localhost:5173/app.html, the browser runner at /run/
npm run typecheck && npm run lint && npm run test:unit   # the gate: CI and `npm run release` run exactly this
npm run test:e2e             # Playwright against its own dev server on :4173; CI skips it, so run it after UI changes
npm run coverage             # every lane under c8 (.c8rc.json), the browser's lines too; open coverage/index.html
```

A spec named `*.unit.spec.ts` runs in Node, `*.spec.ts` in Chromium against the dev server, `*.webkit.spec.ts` in WebKit. Where specs live, and what each kind pins: [Tests](#tests).

## Where things are

| Path | What |
| --- | --- |
| `packages/core` | The study model: a study as plain data and its `.studyflow.yaml` spelling (`model/`), BPMN XML in and out of it and the study in a picture (`document/`, the one place moddle is used), the schema language that compiles the plugins' `*.moddle.yaml` (`notation/`), what a type's attributes are (`element/`), the checks `validate` and `run` apply (`checks/`), and the walk every runtime hosts, with the plan it walks (`engine/`). No React, no I/O. |
| `packages/canvas` | The SVG canvas: a DOM-free `Study` (the document, its verbs and their tools for an AI, undo) and `Canvas` views of it. `src/index.ts` (`Study`, `Canvas`, `renderSvg` and their types) is all the modeler may import; `src/element.ts` is `<studyflow-canvas>`. |
| `packages/modeler` | The editor (React). Bus command `X` runs the `runX` export of a module the core lists (`src/app/bus.ts`), or of a feature's `bus` (its `index.ts` exports its `commands.ts` as `bus`). A feature is a folder of `src/features/` whose `index.ts` exports it (`app/feature.ts`), listed once in `src/features/index.ts`; the core reads what the features give through `contributions` (`app/features.ts`). A command people reach (the palette, the app menu, a key, a composer button) is declared once, in the core's `src/app/commands/table.ts` or its feature's `table.ts`: its label, glyph, keys, when it is offered and what it does. Settings' Advanced page lists the features with the plugins, as plugins, and switches each for the next load. |
| `packages/cli` | The `studyflow` CLI. `run` checks the plan, then hosts a local study itself (`packages/runtime-local`) with the protocol's digest. |
| `packages/desktop` | `studyflow ui`: the built modeler in a Chromium app window. |
| `packages/runtime-browser` | The browser runtime, served at `/run/`: it hosts the walk for one participant, a screen per step. |
| `packages/runtime-local` | The local runtime (`src/run.ts` hosts the walk: the runners' processes, the run repository and its prov record, what a re-run reuses; `src/w3c.ts`, `src/rocrate.ts` and `src/ocel.ts` write a run's record as W3C PROV-O, a Workflow Run RO-Crate's metadata and an OCEL 2.0 log). `CONTRACT.md` is the contract every partial runner follows, `python/` the SDK that speaks it for a runner in Python, and `WALK.md` says how the walk goes. |
| `plugins/<name>` | One plugin per folder: `SKILL.md`, a vocabulary (a moddle package in `*.moddle.yaml`, its palette templates included), runners (`local.py` and the modules it imports beside it, `browser/`), a `modeler.ts` (a `PluginModule`: what it adds to the modeler, and the app's features it `needs`), `examples/`, `tests/`, and `test_*.py`, the Python runner's self-checks. |

## Rules

- ESLint holds eight boundaries: core imports no React and names no bpmn-js service; moddle is `core/document`'s, and everything else reads and writes a study through the study model and BPMN XML through `@core/document`; the modeler and the browser runtime never import each other; the modeler reaches the canvas through its index, and `<studyflow-canvas>` (`element.ts`) is built on that index alone; the modeler's core (`src/app/`) imports none of its features (`src/features/<name>/`), and a feature or a plugin reaches a feature only through its `index.ts`; the canvas's `src/study/` needs no DOM (it imports only itself and core); and the canvas's views write only through the study's verbs and `settle`, never its mutator.
- Three rules hold in core, the canvas, the runtimes and the CLI, each kept by lint or a spec:
  - A process is local: one function lists its steps in order (`hostRun` for a local run, `play` for a browser run). Importing a module does nothing but give what it exports, so nothing registers itself as it is imported (a plugin's browser module exports its `nodes`).
  - A dependency is explicit: a function reads its arguments. The walk takes time and chance from its host (`engine/machine.ts` alone names the machine's); the CLI's entry (`cli.ts`) alone reads the process and the user's home, and hands each command and the local runtime what they use; the canvas draws in the document it is handed, and a study tells the time by the clock in its options; core and the canvas keep no module-level `let`.
  - A value has one owner: the schemas' catalog is the metamodel's (`model.metamodel.catalog`), a type's name and the type tables are `core/constants.ts`'s, in a map per package (`BPMN.Task`, `BPMNDI.BPMNShape`, `STUDYFLOW.Study`, `PROV.Activity`, never the literal outside a spec), a qualified name is taken apart by `core/naming.ts` alone (`toPrefix`, `toLocalName`), a path alias is `tsconfig.json`'s, a colour of the modeler's chrome or the browser runner's screens is a token of the theme in `assets/css/app.css` (`text-ink-muted`, `bg-hovered`, `border-line`, `text-danger-700`, `bg-runner-accent`; lint refuses a palette class, black or white, or a colour written out), the canvas's ink is `INK`'s, a word either app shows is written in English where it is used, through `t` (`t('Last saved {when}', { when })`, from its `i18n.ts`), and listed in its `src/locales/en.json` (JSON, the English text as the key, `_one`/`_other` for a count, no library), which typecheck holds every `t` to and a translator translates as a sibling file listed in `i18n.ts`; a placeholder, in a study's text or an app's words, is `core/placeholder.ts`'s (`{name}`, `{name.field}`, `{share:%}` in a view); an attribute's label is `attributeLabel`'s; lint refuses words that skip `t`, and what TypeScript and Python both compute is held equal by a fixture both read (`tests/fixtures/`, `packages/runtime-local/python/chromium.json`).
- In the modeler they hold for the open study: `boot` starts the app and `openStudy` opens a study; its state is the editor's (`app/editor/port.ts`: the study, the canvas, the linked file, the review), which a view reads from its owner (`app/editor/hooks.ts`); the editor's bus carries commands only. What the whole page shares (the settings, the notices, the open menu) is a module's, kept in a `cell` (`app/cell.ts`), and lint refuses any other module state.
- `packages/` names no plugin but the required ones, whose schemas say `required: true` (`studyflow`). A plugin declares what the apps need, in its schema ([plugins/SCHEMAS.md](plugins/SCHEMAS.md)), `modeler.ts` or `browser/vite.ts`, and the apps find it.
- Boundaries follow domain-driven design. Studyflow is one bounded context, and its runtime contracts are the published language a plugin speaks to it: a partial runner for the local runtime ([packages/runtime-local/CONTRACT.md](packages/runtime-local/CONTRACT.md)), a node module for the browser runtime (`packages/runtime-browser/src/nodes/README.md`). A plugin is the anti-corruption layer between Studyflow and a domain's tools: its vocabulary gives authors the domain's elements, and its runners translate between the contract and each tool's own protocol. So nothing in `packages/`, the plan or the contracts names a tool's internals.
- Each context keeps its own language. Studyflow's terms (study, run, step, runtime, runner, plugin, plan) mean the same in every plugin; a domain's live in its plugin's vocabulary and `SKILL.md` (Behaverse's instrument and timeline in `plugins/behaverse`); a tool's stay behind its protocol.
- No backward-compatibility code: an old diagram is updated in place, never aliased.
- A new short form in `.studyflow.yaml` must be reversible, and the long form must still load. `packages/core/tests/studyflow-yaml.unit.spec.ts` pins the spelling.
- A docs figure is a Studyflow diagram, never Mermaid: a `.studyflow.yaml` in `docs/assets/img/diagrams/`, and the `.studyflow.svg` beside it that `node packages/cli/dist/studyflow.mjs convert <figure>.studyflow.yaml <figure>.studyflow.svg --modeler` draws after `npm run build`.
- The canvas is its own design, not a bpmn-js copy: remove rather than add, no bpmn-js class names, colours from `INK` (`view/theme.ts`).
- Icons are Tailwind iconify classes read from the stylesheet, chosen for what they say from any set `assets/css/app.css` loads: a glyph drawn at a 2px line where one fits (Tabler, Lucide, MDI's outline), else Phosphor's regular weight; never a weight variant or a thickened glyph. A BPMN element keeps BPMN's notation: chrome draws its ring or diamond around the canvas's symbol (`bpmn-start`, `bpmn-gateway`, … in `app.css`).
- The one version is in the root `package.json`, and only `npm run release` writes it (with `Formula/studyflow.rb`).

## Tests

- A spec lives next to the code it tests, in `packages/<name>/tests` or `plugins/<name>/tests`, an e2e spec too (a plugin's or a runtime's screens). `tests/` holds the modeler's specs, the CLI's, the e2e specs of the modeler, and the helpers they share: `schemas.ts` (`freshMetamodel()`, the shipped schemas' metamodel with its catalog, and `freshModdle()`), `utils.ts` (the shipped examples, the e2e steps), `appCommands.ts` (an app command run from the palette by its id), `exporterFixture.ts`, and `e2e.ts`, the `test` every e2e spec takes (lint holds it), which records the browser's coverage under `npm run coverage`.
- Pin a behaviour once, in the cheapest spec that sees it: a unit spec before an e2e one, the canvas through `src/index.ts` before a private helper. Look for the behaviour before adding a test, and add a row to its table rather than a near-copy.
- An e2e spec is for what needs a browser, such as files, pickers and the UI wired end to end. One flow per feature.
- Every shipped example gets two checks, each from one loop: its YAML is spelled the way the modeler writes it (`packages/core/tests/studyflow-yaml.unit.spec.ts`), and the canvas draws what its DI says (`packages/canvas/tests/canvas-render.unit.spec.ts`). No spec counts the examples or snapshots a drawing.
- Core specs use core types, the studyflow and cognitive examples, or a fixture written inline. A plugin's specs pin its seam: what it claims, hands on, exports or opens. Deleting a plugin then deletes only its own tests.
- A bug fix comes with the one test that fails without it.

## Gotchas

- A new path alias goes in `tsconfig.json` `paths`, which the Vite apps read too (`vite.shared.ts`), so the file stays plain JSON, without comments. It takes no `#` prefix: Playwright hands `#…` specifiers to Node's package imports.
- `?raw` and `#assets` imports resolve only under Vite, so a module a unit spec imports must not carry one. Nor may it read `import.meta` in the modeler, whose version and tool name are `app/version.ts`'s for that reason.
- A `tests/` folder inside an ESM package needs a `package.json` of `{"type": "commonjs"}`, or Playwright fails to load it.
- moddle rewrites the package descriptors it registers, so give each `BpmnModdle` its own copy (`structuredClone`): `moddleOf` keeps one per metamodel, and a spec takes one from `freshModdle()`.
- `packages/electron` is a local screenshot tool: not a workspace, not the desktop app.
- `.c8rc.json`'s includes start with `**/`: c8 matches the sources it remaps from a CLI spec's built bundle as `file://` URLs, which a pattern relative to the root never matches, and every line of them then reads covered.
- `.c8rc.json` leaves out what no test can run: a module of types alone (it compiles to nothing, so every line would read uncovered) and what a plugin adds to the dev server (`browser/vite.ts`, its `.mjs` middleware), which runs in the Vite process Playwright stops before it writes coverage. List a new types-only module there. A module both Node and the browser run can list a function twice, once never called, so the function figure reads low.
