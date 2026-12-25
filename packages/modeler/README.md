# @behaverse/studyflow-modeler

The visual editor: an SVG canvas ([packages/canvas](../canvas/)) in a React shell, with the palette, inspector, templates, and connection rules generated from the plugins' schemas.
It is served at `/app.html`; `/` redirects to the landing page, and the examples gallery is the app's New Study dialog.

```bash
npm run dev                          # from the repo root: http://localhost:5173/app.html
```

An example is a `.studyflow.yaml` in `plugins/<name>/examples/`, saved from the modeler.
The gallery draws its card when it opens (`src/features/gallery/examples/preview.ts`).

## How it is put together

`app.html` loads `src/index.tsx`, which hands `app/boot.ts` the app's features (`features/index.ts`) and the plugins' (`pluginModules.ts`), and renders `app/App.tsx` with the editor it made.
`boot` lists the start in order: the features, on or off by the Settings; the enabled schemas (`@core/notation/loader`) and the installed plugins'; the study (the copy this browser kept, else a new one).
Then the editor mounted on it (`app/editor/mount.ts`: the canvas, the linked file, the review and the token simulator) and auto-save; the file the last session was linked to, and the file `?open=` names; the watch on the linked file; and what each feature runs on the editor.
The file `?open=` names opens before App shows, unless the study brought back has unsaved changes to ask about.
App then places the rest of the UI around the canvas, each part reading the editor through `useModeler()`.

A view changes the document by calling the study's verbs: `study.set` for an attribute, `study.revise` for anything more, one call one undo step.
What takes more than one verb is a plain function beside its view, which takes the editor or the study (`app/shape/goToElement.ts`, `features/inspector/edits.ts`).
A view hears what changed from its owner: the hooks in `app/editor/hooks.ts` follow the canvas for the selection and the scope, the study for its revision and its metamodel, and the editor for its review.
Auto-save and the simulator hear the study and the canvas themselves.
What the canvas asks of the app (the `a` key, a double click, a flow's +), it asks as an event, which the tools hear and open the Add panel for (`features/palette/popup/openers.ts`).

Opening a study is one function whatever is opened (`app/open/openFile.ts`'s `openStudy`: a file, a recent one, a template, a new study): it reads the text, asks before it replaces changes that are in no file, loads it, names the study, links the file, remembers it and fits the view.

## Core and features

The core is `src/app/`: the canvas and the editor, the file (open, save, export, auto-save, the review of a version written elsewhere), Settings, notices, the command palette, the nav bar and the composer.
Each part the app can do without is a folder of `src/features/`, whose `index.ts` exports it as a `Feature` (`app/feature.ts`) and says what the rest may use of it; `features/index.ts` lists them once, each after the features it needs.
The core never imports a feature, and a feature reaches another only through its `index.ts` (lint holds both).
The core reads what the features that are on give through its points (`contributions`, `app/features.ts`): commands, views, dialogs, a composer face for a mode, the ways to run the study that the composer's Run offers (`runs`), the selection's commands, panels in its slots, and the points plugins give (below).
The slots (`Slot.tsx`) are the left and right edges, over the canvas, the nav bar's end, the composer's home face and the composer itself.
A feature's `attach` is what it runs on the editor.

Settings' Advanced page calls the features plugins too, and lists them with the shipped plugins and those installed beside the CLI, a line each (`app/settings/pluginList.ts`): its id, the ids it needs and what it gives.
A feature's switch is for the next load (`disabledFeatures`); one that needs a switched-off feature is off with it, and so is what a plugin adds. A switched-off feature's code still loads: only what it gives is left out.
A shipped plugin's switch is its vocabulary's (`disabledSchemas`): on, it loads at once, off, at the next load; a required or an installed one has none.
Its pages of Settings, its Save destinations and its reporting documents come and go with it (`app/offered.ts`).
The page's other section resets the app: everything this browser keeps for it is cleared (`resetApp`, `app/settings/store.ts`).
`tests/features.unit.spec.ts` holds the features' list to its folders, its order and its needs, `tests/settings-plugins.unit.spec.ts` the page's list to a line a plugin, and `tests/modeler.features.spec.ts` loads the app with each feature off, and all of them.

## Folders

`app/` holds boot (`boot.ts`), the top-level layout, the editor's context (`contexts.ts`) and the mode (`mode.ts`: editing, simulating, replaying or reviewing, answered from the owner of each).
It also holds the features the page runs with (`feature.ts`, `features.ts`) and the slots that place their panels (`Slot.tsx`), the dialogs (`Dialogs.tsx`, with the hidden `open-file-input` the CLI and the e2e specs drive), notices, and `cell.ts`, what a page-wide store keeps its state in.

`app/editor/` is the `Editor` type (`port.ts`), `mountEditor`, and the hooks a view reads the editor with (`hooks.ts`).

`app/diagram/` holds the file formats (`formats.ts`: what opens, what saves, what a feature adds), auto-save and the copy this browser keeps (`autosave.ts`, `draft.ts`).
It also holds the linked file (`link.ts`: the file, how it stands to the canvas, one write at a time), its pickers (`fileHandle.ts`) and saving back into it (`save.ts`).
The files opened lately are `recentFiles.ts` (the handles this browser keeps, and the list the desktop app serves), and `pastedImageNotice.ts` says that only a PNG keeps a pasted image.

`app/open/` is the Open dialog, the picker, `openStudy` and `newStudy`, and what it asks about unsaved changes (`UnsavedQuestion.tsx`).
`app/export/` is the encoders (`commands.ts`), the Save dialog and the export model the projections read, among them draw.io (`features/drawio/`) and LinkML (`features/linkml/`).

`features/inspector/` is the side panel, closed by default (`visibility.ts`, kept with the Settings).
Closed, a selected shape's pad holds the inline inspector (`InlineInspector.tsx`): its name and the fields its schema marks `showInline` (`categories.ts`'s `inlineFields`); All Properties opens the panel.
`Panel.tsx` follows the selection and heads it with the element's glyph and name, on one line.
`SectionList.tsx` lists its fields as sections that fold, a category of the schemas each, left as a person folded them (`visibility.ts`); `categories.ts` files the attributes and titles a plugin's own section after the element's type.
`registry.tsx` picks an input per attribute (`inputs.tsx`, `editors.tsx`); an optional text is a field that reads None and clears in one press.
What a section shows beyond attributes is its own file (`state.tsx`, `dataFlow.tsx`, `loop.tsx`, `participants.tsx`, `message.tsx`), listed in `sections.tsx`, each over a pure helper module the unit specs pin.

`features/layout/` is Auto Layout (`index.ts`): the canvas's three formats as the palette lists them (Auto Layout, which mixes the ways, then Horizontal and Vertical, its choices).
Its command lays the study out in one (`study.layout({ format })`) and fits it; a format the study cannot take says why in a notice.

`app/review/` handles a version written into the linked file elsewhere, such as an assistant's through `studyflow mcp`'s save.
`watch.ts` looks at the file while the page is in view, and `commands.ts` brings the version onto the canvas as one edit (the study's `adopt`), read-only and marked.
Accept keeps it as one undo step; Discard puts the canvas's own back, for the next save to write.
The composer's review face (`app/composer/faces/ReviewFace.tsx`) lists what it changed (`changes.ts`).

`features/provenance/` holds the run trail and its replay on the canvas (`replay.ts`), which the composer's replay face drives; each record's mark is in its branch's colour, in the shape of what became of it, which the legend under the trail spells out.
Its minimap (`features/provenance/minimap/`) is the whole diagram small, with the elements a host names ringed (the replay's current step).
`app/provenance/` is the trail a save stamps and the user it names.
`features/simulation/` and `app/simulation/` are the token simulator, which shows dry runs of core's walk and pauses or steps to where a token arrives next.
`features/run/` is Run in the Browser: what the runner itself says of the study (`verdict.ts`), the card (`RunQuestion.tsx`), and opening the runner with the values it was given.
The card lists what stops a run, asks about a plan with problems, and asks for the values a study leaves to its link.

`app/views/` is the views dialog (`ViewsDialog.tsx`), the app's one dialog frame with a tab for each view, which the composer's toggle and the Show commands open.
The views are the schedule (`features/schedule/`: its rows are `app/schedule/rows.ts`, which plugins read too, and its drawing `layout.ts`), the checklists (`features/checklist/`, ticked and added to there), and the provenance.
Then the manuscript's figure (`features/manuscript/`: a format to choose, then one Download), and each reporting document a plugin in use draws, a tab of its own under its guideline's name (`features/reporting/index.ts` lists a view a document).
Each view follows the selection, and a press on a row shows its element on the canvas, closing the dialog; an empty one offers what it needs, and the dialog fills the window as every dialog can.

`app/settings/` is Settings, and `features/gallery/` the New Study dialog: a start page (the empty study and the examples the plugins feature; the files opened lately), and every example on its plugin's shelf under All Templates. Its cards are `features/gallery/examples/`.
`app/shape/` is what an add makes and going to an element; a template drops through the canvas (`study/templates.ts`).
`app/draw/` is the icon maps, with the glyph each element wears in chrome; `app/elementLabel.ts` is what an element is called there: its name, else its type in words, never its id.
`app/ui/` is the shared styles and controls: the dialog, the segmented `Choices`, the native `Select`.
A plugin turned on loads without a reload (`app/plugins.ts`): the study is read again on the new metamodel; turning one off waits for a reload.

## The chrome

The chrome keeps one job per edge, so where a thing is follows from what it is: the top row says where you are (the file, the trail), the left holds what to add, the right the details of what is shown, the bottom what to do next; the context pad acts on the selection beside it.
Each action has one place to see it, and at most one key: the app menu holds the app's own (New Study, Open File, Save As, Settings, Help), the composer the study's, the pad the selection's, and ⌘K finds any of them by name.
Each of the app's commands is declared once, the core's in `src/app/commands/table.ts` and a feature's in its own `table.ts`, and every menu, key and button that offers it reads it there.
The selection wears the one accent everywhere it shows (its outline, the pad's ring, the composer's chip), and Esc lets it go.

The tools column on the left (`features/palette/`) holds the five kinds (`groups.ts`), each a flyout, the entries a person pinned, and the + that opens the Add panel (`popup/addMenu.ts`).
The Add panel holds everything the enabled plugins add (`catalog.ts`, which the flyouts and the pad's Change menu read too), found by name and narrowed by plugin; its Templates view draws each template as what it drops (`templatePicture.ts`).
Which popup menu is open is `popupMenus.ts`, and each is built beside the Add panel's (`replaceMenu.ts` for the pad's Change menu, `styleMenu.ts` for its colours and text).
A double click on the canvas opens the Add panel there, and the pad's append (or `a`) after the selection.

The nav bar (`app/navbar/`) is the top row: the app's menu (the app's own commands: new, open, save, settings, docs), the file (`FileStatus.tsx` over the pure `fileState.ts`), the drill-down trail (`app/drilldown/`), and the inspector's toggle.

The composer (`app/composer/`) is the bar at the bottom that turns to what is needed: `Composer.tsx` is the bar, and `face.ts` picks its face from the app's state.
Each face is a module of its own: `app/composer/faces/`, the simulation's in `features/simulation/`, the replay's in `features/provenance/`.
It shows a first step on a blank study, then the commands with Run, the selection as their context, a simulation's transport (pause, step, stop), a replay's (the run trail's transport and track, over `features/provenance/replay.ts`), and a version written into the file elsewhere, to accept or discard (over `app/review/`).
Run (`RunButton.tsx`) is one button for every way the features run the study (`runs`): it repeats the way pressed last and lists them all in the menu beside it.
The plan's checklist before a run shows each problem's element and mends it where its check says how (core's `Issue.fix`).

The composer's prompt and ⌘K open the one command palette (`app/commandPalette/PaletteProvider.tsx`), which grows out of the composer.
Unsearched, it lists what is at hand: the pad's commands on the selection, then the study's.
`features/contextPad/entries.ts` says what both offer, a group after another (what adds, connects, changes and deletes), and `features/contextPad/actions.ts` runs it.
A family of commands shares one row with a chip for each choice (Show and the views, Auto Layout and its directions: a command's `family` and `choice`, `app/commandPalette/types.ts`'s `paletteRows`), which the arrow keys walk down and along.
The app menu's own commands are found by name, and so are the study's elements, each row in the glyph the canvas draws on its element (`app/draw/icons.ts`'s `elementGlyph`).

## Look

The chrome follows macOS in four materials: a panel stands on the canvas (the nav bar's bars and trail, the palette, the inspector, the context pad, the minimap, the composer), a menu opens from one (popups, flyouts, the file card, dropdown lists), a sheet takes the page (dialogs, the views, the command palette), and a field sits in any of them.
One hairline draws every edge and rule, one shadow lifts a menu and a sheet, one accent draws every focus ring and selection, and the default button is ink (`app/ui/styles.ts`; the colours are tokens of `assets/css/app.css`).
Spacing is on a 4px grid: every floating thing sits 8 from the window's edge and 8 from the next (`top-2`, `left-2`, `right-2`, `bottom-2`).
A bar is 40 tall, with 6 round its 28px controls and 4 between them: 5 of padding inside its 1px hairline, so the 6 holds on every side.
A menu or a list pads 6 round its 32px rows, and opens 6 from what opened it. A card, or a panel of content like the inspector, pads 16. A token (a chip, a badge) is 24 tall, a field 32.

## Plugins

Plugins add to the modeler through `plugins/<name>/modeler.ts`, whose default export is a `PluginModule` (`app/feature.ts`), with its components in `plugins/<name>/modeler/`: `pluginModules.ts` makes each a feature named after its plugin.
It gives the points any feature may give; those plugins use are the exports it writes, the foreign formats it opens, pages of Settings (`app/settings/sections.ts`), places "Save" sends a study besides this machine (`app/export/destinations.ts`), reporting documents, the examples the New Study dialog leads with (`featured`), and views shown in the canvas's place.
Its `needs` names the app's features it reaches, through their `index.ts` (the storyboard's: the inspector and the tools).
The behaverse plugin's account is such a page, and its publishing such a place.

## Where state lives

What belongs to the open study is a field of the editor (`app/editor/port.ts`), each with one way to change it.
A view reads it from its owner through a hook (`app/editor/hooks.ts`), so it holds no copy that can fall behind:

| On the editor | What |
| --- | --- |
| `study` | The document, its undo history, its revision and its metamodel. |
| `canvas` | The selection, the scope and the camera. |
| `link` (`app/diagram/link.ts`) | The file the study saves into and how it stands to the canvas (clean, dirty, saving, conflict, blocked, error). Unsaved is the study's revision against the one last opened, saved or downloaded. |
| `review` (`app/review/store.ts`) | The version written into the linked file elsewhere that stands on the canvas, which auto-save stands down for. |
| `simulation` | The token simulator. |

What the whole page shares, and no study owns, is a module's, its state in a `cell` (`app/cell.ts`: `get`, one `set` that tells the followers, `subscribe`, and `useCell` for a view).
Lint refuses any other module state.

| Store | What |
| --- | --- |
| `app/settings/store.ts` | The Settings, in localStorage: the features switched off among them, and what the chrome was left as (the inspector open or closed and its sections folded or not, the tools pinned, the way to run pressed last). |
| `app/features.ts` | The features the page runs with, on or off: boot keeps them, once. |
| `app/mode.ts` | Whether the run trail is replaying on the canvas, which the provenance opens and closes. |
| `app/noticeStore.ts` | The notices at the bottom of the screen. |
| `app/open/unsaved.ts` | The question about unsaved changes, while the study that would replace them waits for the answer. |
| `features/palette/popupMenus.ts` | The popup menu that is open, so the pad, the `a` key and a double click on the canvas open one without holding a component. |
| `app/views/store.ts`, `app/canvasView.ts`, `features/inspector/visibility.ts` | The view the views dialog shows, a plugin's view standing in for the canvas, the inspector's width over the canvas. |
| `features/run/run.ts` | Run's card while it is up, and the values it was given for a study that leaves some to its link, kept while the page is open. |
| `app/diagram/recentFiles.ts`, `app/installedSchemas.ts` | The files opened lately; the installed plugins' schemas the page was served with. |
| `app/plugins.ts` | The shipped schemas the boot read, and where each came from: Settings › Advanced orders the sources (`app/schemaSources.ts`: the folder `studyflow ui --schemas` serves, the schemas repository, the packaged ones); every source is read, and one higher up overrides the same schema lower down. |

A page loaded again comes back from two things auto-save keeps together (`app/diagram/autosave.ts`): the copy of the study in this browser (`app/diagram/draft.ts`, localStorage) and the link to its file (`handleStore.ts`, IndexedDB, the one place a browser keeps a file handle).
The copy says whether it holds changes that are in no file.
The link names the copy by its digest, so the boot picks the link up only with the copy it speaks of: a study never comes back under a file that holds another, marked saved.
Once the copy holds an edit to a study opened by `?open=`, the address loses the parameter, which would open the original over it.

Two more things are kept in this browser beside the Settings, each by the feature that reads it: the width the inspector was dragged to (`features/inspector/panelWidth.ts`) and the user's email (`app/provenance/user.ts`).
The gallery's cards and the templates' pictures are memos kept per metamodel (`features/gallery/examples/entries.ts`, `features/palette/templatePicture.ts`).
Everything else is derived from the document on each render, or is one view's React state.
