# @behaverse/studyflow-canvas

Studyflow's editable SVG canvas: plain TypeScript and SVG, no bpmn-js and no framework.

- A `Study` is the document, with no DOM: its reads, its verbs, its undo history and the news of each change, all by id.
- A `Canvas` is a view of one, and several may share it.
- `renderSvg` draws one without a view.

The index (`src/index.ts`) exports those three and their types, nothing else, and the modeler imports the index only (lint-enforced).
`./element` is `<studyflow-canvas>`.

```ts
const study = await Study.open(yamlOrXml, { metamodel });
const canvas = new Canvas(container, study);

const made = study.append({ from: 'Consent', type: 'bpmn:UserTask', name: 'Screen' }); // { ok, id, added, changed, removed }
study.can('connect', { from: made.id! });                                              // { ok, reason? }, writing nothing
study.on('change', ({ cause, added, changed, removed }) => { /* ids */ });
canvas.select(made.id!);
```

## Study

- **Open and write the file:** `Study.open(text, { metamodel })` (`.studyflow.yaml` or BPMN XML), `Study.of(model)` (a study model, edited in place from then on), `load(text)`, `toYaml()`, `toXml()`.
  A document with no drawing (hand-written, or from a tool that draws none) is drawn and laid out as it is read, as `layout` lays one out.
  A drawn one gets a route for each data association it leaves out whose ends it draws.
  What a sub-process drawn closed holds, when the document leaves its drawing out, is drawn on that sub-process's plane and left out of the file until an edit touches it.
- **Read, as data:** `root`, `get(id)` and `list({ kind, type, within })` return `ElementRecord`s: what an element is, where it sits and on which plane, its links by id, and the look `style` gave it.
  `attributes(id)` is what `set` takes on an element: each attribute by the name the file spells, its type, description and enumeration values, and what it holds now.
  `catalog()` is what `add` takes (the BPMN shape types, the schema types extending them, the templates).
  `revision`, `canUndo`, `canRedo`.
  In-process only: `model` and `element(id)`, the study model a record leaves out.
- **Verbs**, each one JSON argument naming elements by id, each one `StudyResult` (the ids it added, changed and removed, the `id` of what it made, or `ok: false` and why):
  `add`, `append`, `insert` (a step on a sequence flow, between its ends, what follows moved on to make room), `connect`, `replace`, `move` (by a delta, and into a container), `reconnect`, `resize`, `reroute`,
  `paste` (a `.studyflow.yaml` document's shapes and flows, centred `at` a point, into a container; an id the study holds is swapped for a fresh one),
  `layout` (the whole diagram laid out afresh in a `format`: [Auto layout](#auto-layout)), `set` ('name' renames; an attribute no schema declares is refused), `remove`, `style`, `expand`, `collapse`,
  `batch({ steps })` (verbs by name, one edit and one undo step, all or nothing), `undo`, `redo`.
  In-process only: `revise(id, write)`, for writes on the study model `set` cannot spell.
- **Copy:** `copy({ ids })` is a read: the shapes with what they hold, the boundary events on them and the flows between them, as a `.studyflow.yaml` document of their own (a group brings its category), which `paste` takes.
  Pools, lanes and a flow without its ends stay behind, and so does every reference to what does.
- **Pasted images:** `pasteImage({ png, at, into })` draws a PNG's bytes as one edit: a text annotation of format `image/png` whose text is the id of those bytes, which the study holds beside its document rather than in it.
  `pastedImages()` gives the bytes it still draws and `load(text, pastedImages)` takes them back.
  `toYaml()`, `toXml()` and `renderSvg` leave pasted images out; `toYaml({ pastedImages: true })` and `renderSvg(study, { document, pastedImages: true })` are for a `.studyflow.png`, the one file that keeps them.
- **Would it run?** `can(tool, args)` answers for any write without writing.
  For `append`, `connect` and `replace` it asks the rules, so what the argument leaves out it asks about any (`can('append', { from })`: may anything follow?); any other write it runs on a copy of the document.
- **What the file spells:** `set` takes a structured attribute (a loop marker, an event's definitions, a condition, a scope's properties, the data a step reads) or a reference (a gateway's `default`) as the `.studyflow.yaml` file spells it.
  The document's tree with that key changed is read back whole, so a name it cites is checked against what the document holds.
  The inspector's edits, as tools: `describe({ type, extension })` lists what a type takes, `item({ id, structure })` says what a message flow carries or a property holds, and `bands({ id, top, bottom, initiator, kinds })` who takes a choreography task's bands (a participant by id, or a name), which starts the exchange, and what kind of actor each is.
- **Changes:** `on('change')` says each one once, by id: an edit (one commit), a load, an undo, a redo.
- **For an AI**, in the shape MCP lists and calls tools: `Study.tools` (each a name, a description, the JSON Schema of its one argument, read-only and destructive hints) and `call(name, args)` (the argument checked against its schema, a write all or nothing, one JSON object back).
  The reads are `document` (the `.studyflow.yaml` text), `get`, `list` (by kind, type, container or name; without the drawing unless asked), `attributes`, `describe`, `catalog`, `can` and `copy`.
  Every verb but `revise` and `pasteImage` is a tool, so a model can `paste` a fragment it writes in the file's own spelling.
  An MCP server is a thin adapter over `tools`, `call` and `on('change')`.

## Auto layout

`layout({ format })` lays the whole diagram out afresh as one edit, in one of three formats; a second layout moves nothing.

- `horizontal` runs the flow left to right.
- `vertical` runs it down the page: pools stand side by side as columns with their names' bands on their left (one drawn closed as wide as a step).
  Lanes stay bands across the page, one under the other, each a flow of its own, with the flow running down through them.
- `mixed` leaves the ways open: the study across or down, and each open sub-process the same way or the other (a step's detail down beside a flow across, or across under a flow down).
  A flow longer than a page is carried on along further lines, cut where one flow alone carries on, which is led back round the lines.
  It lays the study out each way and keeps what strains the reader least: flows through shapes, crossings, bends, length, and how far the whole must be shrunk to fit a page.
  It keeps across throughout unless another way reads clearly better, and the way a drawing already shows unless another does.
- Without a format the flow runs as the drawing has it: down the page when it is drawn so with no pools or lanes, else across.

In every format:

- The flow runs in layers: loops are set aside where the drawing shows them going back, as long as the layers bear that out; a start stands just before its step, and an end one branch of a split runs into stands under the split.
- A lane is a band of rows and a pool a stack of lanes.
  Pools keep the order they stand in, down the page where they are stacked and across it where they stand side by side.
- Pools share their layers, a message counting as a flow; a flow into another lane may run straight down, one within a lane always moves on.
- Lanes that are the phases of one flow, each handing on only to later ones, each start again at the left edge.
- The branches of a split stand round its row, the middle one on it (the first of two), so a split and its join share a line.
- A shape keeps room for its boundary events and captions and for what stands under it: the end each boundary event on its bottom edge leads to, under that event, and the data only it uses, under its middle (over it where ends hang under it), clear of the messages it sends.
- A shape much wider than most spans the layers it covers, so what other rows and bands do meanwhile stands under it.
- The data several steps share stands in a row under them; what no flow joins keeps its arrangement, or stands in rows when it had none.
- A group is drawn round what it held and what its category names.
- Every flow is routed afresh, and those the router lays on one line are slid apart.

## Canvas

`new Canvas(container, study, { iconResolver, editable, snapToGrid, insets })` draws in the container's document.
Each view keeps its own selection, scope and camera; `editable: false` (or `setEditable`) makes one a view to look at: it selects, pans and zooms, and edits nothing.

- **Selection and scope:** `selection` (ids, the same array until it changes) and `select(ids)`.
  `scope` (the id of the container the view is drilled into), `setScope(id)` (`undefined` goes back out) and `scopePath`; `draws(id)`, whether the view draws an element.
- **Camera:** `viewbox` (with `shown`, the region the view shows: the viewBox widened to the view's own shape) and `setViewbox(box)`; `zoom(to)` (a scale, `'in'`, `'out'` or `'fit'`) and `reveal(id)`, which glide there; `screenBox(id)`, an element's box on screen.
  A fit and a reveal keep the diagram clear of the host's own UI: `insets()` says how far that reaches into the view from each edge, and is asked each time, so it may measure the page.
- **Host overlays:** `anchor(el, ids, side?)` keeps a host element beside the outline of those elements (`'below'`: under it, or over it where there is no room), clear of what the host's `insets` cover, following the camera and the edits and stepping aside for a gesture.
  The context pad floats on it, and the modeler's inline inspector under its step.
  `mark(ids, marker, on?)` draws `dimmed` and `error` itself, and any other marker is a class `sf-mark-<marker>` for the host's CSS.
  `layer(name)` is a layer of the host's own above the diagram, in diagram coordinates.
  The palette is also CSS properties (`--sf-ink-text` and the rest), for a host drawing beside it.
- **A person's edits:** `startCreate(event, what)`, `addAt(what, at)` (where a double-click fell), `append(from, what)` and its ghost `previewAppend(from, what)`, `insert(edge, what)` (the + a hovered flow shows), `startConnect(from, event)`, `editLabel(id)`, `selectAll()`, `deleteSelection()`, each over the study's verbs.
  Ctrl/Cmd+Z undoes and Shift+Ctrl/Cmd+Z redoes, through the study.
  The view answers the browser's copy, cut and paste with `.studyflow.yaml` text on the clipboard (a paste lands under the pointer, selected), and Ctrl/Cmd+D duplicates the selection beside itself.
- **Events**, through `on(event, listener)`: `select` (the ids selected), `scope` (what it shows: on a drill-down, and whenever it draws its study afresh after a load, an undo or a redo, before it reselects), `appendMenu` (the `a` key, on the selection),
  `addMenu` (a double-click on the background, at a point), `insertMenu` (a flow's + pressed), `camera` (each move of the camera and change of the view's size, as `viewbox`).
  What an edit did, the study says, after every view has drawn it.
- `destroy()` hands the container back clean.

A caption shows the values its `{placeholders}` name, the last run's state or else what the file declares; the model keeps the raw name.
Icons are what `iconResolver` answers for a type (`null` draws none), and otherwise the canvas's own glyph, when it has one.

A view also draws two links the file does not hold, worked out from what it shows each time it draws:

- a data association to a step inside a sub-process drawn closed goes to that sub-process, once for each data element and direction;
- an element whose `schema` names a schema the view draws is joined to it.

Each runs straight between its ends, in the look of the association it stands for, and is no element: no id, no record, nothing a press hits, nothing the file keeps.

## renderSvg

`renderSvg(study, { document, scope, iconResolver })` is a picture of what a view drilled into `scope` shows, framed on it, with none of the editor's chrome: a gallery card, an export.
It is minted in the `document` it is handed: the page's, or jsdom's outside a browser.

## The element

`defineStudyflowCanvas()` registers `<studyflow-canvas>`, built on the index alone (lint-enforced).
A page hands it a study (`element.study = study`), or names a file with `src` once `element.metamodel` says how to read one (a `studyflow-error` event says why a read failed).
`readonly` makes it a view to look at, and `element.canvas` is the view while it shows one.
It draws in its own light DOM, so give it a size.

## Inside

- `Canvas.ts` is the view: it owns the `<svg>`, the viewport, the renderer, the selection, the label editor and the gestures.
- `study/` is everything that needs no DOM (lint-enforced):
  - `Study.ts` is the document and its verbs; `tools.ts` the verbs as tools, `catalog.ts` what they add, `records.ts` an element as data.
  - `import.ts` builds the scene from the definitions and their DI, `mutator.ts` is the only thing that commits an edit, and `di.ts` writes the DI back.
  - `rules.ts` says what may connect, contain or resize what (a schema's `meta.connectsTo` first, then plain BPMN); `tree.ts` answers containment, paint order and visibility.
  - `orthogonal.ts` routes edges and `edit.ts` edits bendpoints, both docking on core's `document/outline.ts`; `drag.ts` moves, resizes and drops, `hit.ts` hit-tests, `autoplace.ts` places an append.
  - `prototype.ts` describes a new element as data (`NewElement`), `templates.ts` lays a template's elements out, and `clipboard.ts` writes a copy and reads a paste.
  - `layout/` lays the whole diagram out afresh, or only the planes of closed containers; `draft.ts` drafts a drawing for what a document leaves undrawn.
  - `actors.ts` keeps every actor drawn: a collapsed pool for each `bpmn:Participant` with no process, the study's flow in a pool first, taken away with the last band that names it.
  - `implied.ts` works out the links a view draws that the file does not hold; `labels.ts` keeps captions and `text.ts` measures them.
- `interaction/` is pointer and keyboard: `gestures.ts` turns a press into one gesture and drives `study/drag.ts`, `create.ts` or `connect.ts`, through the tools `Canvas.ts` hands it; beside it are `selection.ts`, `labelEditing.ts` and `snapping.ts`.
- `render/` draws one `<g>` per element (`renderer.ts`): the shapes, captions and icons, and among them the links of `study/implied.ts`; `renderSvg.ts` draws a picture.
  A diagram is set in the system's face, so a name beside its type glyph is measured in the document it is drawn in (`measure.ts`: the document's 2D canvas, else the letters' average width).
  The name starts under the glyph's row when its line would touch it; with a line or less of room there, the glyphs stand level with the name, on one row.
- `view/` holds the viewport, the layers, the motion, the `INK` palette and the canvas CSS.
- `element.ts` is `<studyflow-canvas>`, the package's second entry.

An edit, end to end: a pointer press becomes a gesture; while it moves, the gesture writes geometry into the scene and redraws what it touched.
On release the mutator commits: the business objects change, `scene.revision` goes up, the study keeps the new document for undo and says what changed, by id; each view draws what the commit added, changed and removed.
An edit made of several (a replace, an append, a move into a container) is one commit.

Where the page animates (a browser, and no ask for reduced motion: `view/motion.ts`), a view shows what a commit did: what went fades, what came settles in from a ghost's faintness, and what an edit carried far (a layout, a spread) travels there, its connections redrawn once it lands.
A nudge just lands, and a load, a drill-down or an undo draws at once.

## What holds

- The mutator is the only committed writer, and every commit bumps `scene.revision`.
  A view draws from the commit, so an edit never redraws by hand.
- The scene is the truth while editing.
  The canvas reads DI only in `study/import.ts` and writes it only in `study/di.ts`, as one plane.
  It draws the first plane only; a further diagram is kept as the file holds it.
- A caption is an element of its own, with the id `<owner id>_label`.
  What it captions places it, at every commit, whether a view draws it or not, until it is moved by hand or the file gives it a box: then it is `pinned` (its record says so) and stays where it was put.
- Paint order is `zRankOf` (`study/tree.ts`).
- A view's scope is its own state, not the scene's.
  An edge docks on what its own plane shows (`planeOf`), whatever a view is drilled into.
- A move takes a shape's contents, its boundary events and its pinned caption along.
  A route still as the router would draw it is drawn afresh as its ends move; a route bent by hand keeps its bends, re-docked at the moving end.
- Undo is the study's.
  After each commit it keeps the document as its `.studyflow.yaml` tree, in JSON (unless that is what it already holds); `undo()` and `redo()` read one back as a new scene, and each view draws it afresh, keeping its scope, camera and selection by id.
  A load starts the history over.
  A run of arrow-key nudges of one selection is one step, as long as each comes within a second of the last by the study's clock: the `clock` it was opened with (`Study.open(text, { metamodel, clock })`), the machine's where none was given.

## Tests

```bash
npx playwright test --config playwright.unit.config.ts packages/canvas
```

The specs run in Node against a jsdom document (`tests/canvasHarness.ts`).
`study.unit` drives the study with no DOM, as a host and as an MCP client would; `canvas-render` imports every shipped example and checks the drawing against its DI.

## Left out on purpose

The canvas is its own design, not a bpmn-js copy.
It has no nested drill-down planes, drawn grid, segment grips, label leaders, lasso tool, ghost clones or per-shape outlines; do not add them.
