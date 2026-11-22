# @behaverse/studyflow-modeler

The visual editor: an SVG canvas ([packages/canvas](../canvas/)) in a React shell, with the palette, inspector, templates, and connection rules generated from the skills' schemas. Served at `/app.html`; `/` redirects to the landing page, and the examples gallery is the app's New dialog.

```bash
npm run dev                          # from the repo root: http://localhost:5173/app.html
```

An example is a `.studyflow.yaml` in `skills/<name>/examples/`, saved from the modeler. The gallery draws its card when it opens (`src/examples/preview.ts`).

## How it is put together

`app.html` loads `src/index.tsx`, which awaits `app/boot.ts` and renders `app/App.tsx` with the editor it made. `boot` lists the start in order: the enabled schemas (`@core/notation/loader`) and the installed skills', the study (the copy this browser kept, else a new one), the editor mounted on it (`editor/mount.ts`: the canvas, the linked file, the review, the commands and the token simulator), the app's commands and auto-save, the file the last session was linked to, and the file `?open=` names. App then places the rest of the UI around the canvas, each part reading the editor through `useModeler()`.

A view changes the document by sending a command: `executeCommand(editor, { type: 'X', … })` goes to `runX` on the editor's command bus (`editor/bus.ts`), exported by one of the modules `commandBus.ts` lists (a feature's `commands.ts`, and `diagram/save.ts`), and `runX` edits through the study: `study.set` for an attribute, `study.revise` for anything more, one command one undo step. `tests/commands.unit.spec.ts` checks that every `runX` is dispatched from somewhere. The bus carries commands only. What changed, a view hears from its owner: the hooks in `editor/hooks.ts` follow the canvas for the selection and the scope, the study for its revision and its metamodel, and the editor for its review; auto-save and the simulator hear the study and the canvas themselves. The canvas cannot import the app, so what it asks of it (the `a` key, a double click, a flow's +) `mount.ts` sends on as a command (`OpenAppendMenu`, `OpenAddMenu`, `OpenInsertMenu`).

Opening a study is one function whatever is opened (`open/openFile.ts`'s `openStudy`: a file, a recent one, a template, a new study): it reads the text, loads it, names the study, links the file, remembers it and fits the view.

| Folder | What |
| --- | --- |
| `app/` | Boot (`boot.ts`), the top-level layout, the editor and mode contexts (`contexts.ts`: editing, simulating, replaying or reviewing), the dialogs (`Dialogs.tsx`: which one is open, and the hidden `open-file-input` the CLI and the e2e specs drive), notices, and `cell.ts`, what a page-wide store keeps its state in. |
| `editor/` | The `Editor` type (`port.ts`), `mountEditor`, the command bus (`bus.ts`), the hooks a view reads the editor with (`hooks.ts`), and which popup menu is open (`popupMenus.ts`). |
| `diagram/` | The file formats (`formats.ts`: what opens, what saves, what a skill adds), the New and Open commands (`commands.ts`), auto-save and the copy this browser keeps (`autosave.ts`, `draft.ts`), the linked file (`link.ts`: the file, how it stands to the canvas, one write at a time), its pickers (`fileHandle.ts`) and saving back into it (`save.ts`), the files opened lately (`recentFiles.ts`: the handles this browser keeps, and the list the desktop app serves), and the notice that only a PNG keeps a pasted image (`pastedImageNotice.ts`). |
| `open/`, `export/` | The Open dialog, the picker and `openStudy`; the encoders (`commands.ts`), the Save dialog and the export model the projections read. |
| `inspector/` | The side panel, closed by default (`visibility.ts`, kept with the Settings): closed, a selected shape's pad holds the inline inspector (`InlineInspector.tsx`), its id and the fields its schema marks `showInline` (`categories.ts`'s `inlineFields`), and All properties opens the panel. `Panel.tsx` follows the selection, `categories.ts` files attributes under tabs, `registry.tsx` picks an input per attribute (`inputs.tsx`, `editors.tsx`). A section a tab shows beyond attributes is its own file (`state.tsx`, `dataFlow.tsx`, `loop.tsx`, `participants.tsx`, `message.tsx`), each over a pure helper module the unit specs pin. |
| `palette/`, `popup/`, `contextPad/`, `commandPalette/`, `navbar/`, `composer/`, `drilldown/` | The chrome around the canvas. The tools column on the left holds the five kinds, each a flyout, the entries a person pinned, and the + that opens the Add panel (`popup/addMenu.ts`): everything the enabled skills add (`palette/catalog.ts`, which the flyouts and the pad's Change menu read too), found by name and narrowed by skill, and in its Templates view each template drawn as what it drops (`palette/templatePicture.ts`); a double click on the canvas opens it there, and the pad's append (or `a`) after the selection. The nav bar is the top row: the app's menu (the app's own commands: new, open, save, settings, docs) and the file (`FileStatus.tsx` over the pure `fileState.ts`), the drill-down trail, and the inspector's toggle. The composer is the bar at the bottom that turns to what is needed (`Composer.tsx` is the bar, `face.ts` picks its face from the app's state, and each face is a module in `composer/faces/`): a first step on a blank study, the commands with Simulate and Run, the selection as their context, a simulation's transport (pause, step, stop), a replay's (the run trail's transport and track, over `provenance/replay.ts`), a version written into the file elsewhere, to accept or discard (over `review/`), and the plan's checklist before a run, each problem showing its element and mending it where its check says how (core's `Issue.fix`). The composer's prompt and ⌘K open the one palette (`PaletteProvider.tsx`), which grows out of the composer. Unsearched it lists what is at hand: the pad's commands on the selection (`contextPad/entries.ts` says what both offer, `contextPad/actions.ts` runs it), then the study's; the app menu's own are found by name. |
| `layout/` | Auto Layout (`commands.ts`): the canvas's three formats as the palette lists them (Auto Layout, which mixes the ways, then Horizontal and Vertical) and the command that lays the study out in one (`study.layout({ format })`) and fits it; a format the study cannot take says why in a notice. |
| `review/` | A version written into the linked file elsewhere, such as an assistant's through `studyflow mcp`'s save: `watch.ts` looks at the file while the page is in view, and `commands.ts` brings the version onto the canvas as one edit (the study's `adopt`), read-only and marked, until Accept keeps it as one undo step or Discard puts the canvas's own back, for the next save to write. The composer's review face (`composer/faces/ReviewFace.tsx`) lists what it changed (`changes.ts`). |
| `provenance/`, `simulation/`, `minimap/` | The run trail and its replay on the canvas (`replay.ts`), which the composer's replay face drives; the token simulator, which shows dry runs of core's walk and pauses or steps to where a token arrives next; the minimap, the whole diagram small with the elements a host names ringed (the replay's current step). |
| `views/`, `schedule/`, `checklist/`, `manuscript/`, `reporting/` | The views dialog (`views/ViewsDialog.tsx`), the app's one dialog frame with a tab for each view, which the composer's toggle and the Show commands open: the schedule, the checklists (ticked and added to there), the provenance, the manuscript's figure and, while a skill in use draws one, the reporting documents. Each follows the selection, and a press on a row shows its element on the canvas, closing the dialog; an empty one offers what it needs, and the dialog fills the window as every dialog can. |
| `settings/`, `gallery/`, `examples/`, `shape/`, `draw/`, `ui/` | Settings, the New dialog (a start page: a box for describing a study in words, not built yet; the empty study and the examples the skills feature; the files opened lately; and every example on its skill's shelf under All templates), element commands, icon maps, shared styles. A template drops through the canvas (`study/templates.ts`). A skill turned on loads without a reload (`app/skills.ts`): the study is read again on the new metamodel; turning one off waits for a reload. |

The chrome keeps one job per edge, so where a thing is follows from what it is: the top row says where you are (the file, the trail), the left holds what to add, the right the details of what is shown, the bottom what to do next; the context pad acts on the selection beside it. Each action has one place to see it, and at most one key: the app menu holds the app's own (New, Open, Save As, Settings, Help), the composer the study's, the pad the selection's, and ⌘K finds any of them by name. Each of the app's commands is declared once (`src/commands/table.ts`), and every menu, key and button that offers it reads it there. The selection wears the one accent everywhere it shows (its outline, the pad's ring, the inspector's dot, the composer's chip), and Esc lets it go.

Skills add to the modeler through `skills/<name>/modeler.ts` (`skillModules.ts`), with its components in `skills/<name>/modeler/`: exports it writes, foreign formats it opens, inspector sections (`inspector/sections.tsx`), each under a schema category's tab, pages of Settings (`settings/sections.ts`), places "Save" sends a study besides this machine (`export/destinations.ts`), and the examples the New dialog leads with (`featured`); the behaverse skill's account is such a page, and its publishing such a place.

## Where state lives

What belongs to the open study is a field of the editor (`editor/port.ts`), each with one way to change it. A view reads it from its owner through a hook (`editor/hooks.ts`), so it holds no copy that can fall behind:

| On the editor | What |
| --- | --- |
| `study` | The document, its undo history, its revision and its metamodel. |
| `canvas` | The selection, the scope and the camera. |
| `link` (`diagram/link.ts`) | The file the study saves into and how it stands to the canvas (clean, dirty, saving, conflict, blocked, error). Unsaved is the study's revision against the one last written. |
| `review` (`review/store.ts`) | The version written into the linked file elsewhere that stands on the canvas, which auto-save stands down for. |
| `simulation` | The token simulator. |

What the whole page shares, and no study owns, is a module's, its state in a `cell` (`app/cell.ts`: `get`, one `set` that tells the followers, `subscribe`, and `useCell` for a view). Lint refuses any other module state.

| Store | What |
| --- | --- |
| `settings/store.ts` | The Settings, in localStorage. |
| `app/noticeStore.ts` | The notices at the bottom of the screen. |
| `editor/popupMenus.ts` | The popup menu that is open, so the pad, the `a` key and a double click on the canvas open one without holding a component. |
| `views/store.ts`, `app/canvasView.ts`, `inspector/visibility.ts` | The view the views dialog shows, a skill's view standing in for the canvas, the inspector's width over the canvas. |
| `composer/run.ts` | The question Run asks of a plan with problems. |
| `diagram/recentFiles.ts`, `app/installedSchemas.ts` | The files opened lately; the installed skills' schemas the page was served with. |

A page loaded again comes back from two things auto-save keeps together (`diagram/autosave.ts`): the copy of the study in this browser (`diagram/draft.ts`, localStorage) and the link to its file (`handleStore.ts`, IndexedDB, the one place a browser keeps a file handle). The link kept says how the file stood to that copy and names it by its digest, so the boot picks the link up only with the copy it speaks of: a study never comes back under a file that holds another, marked saved.

Two more things are kept in this browser beside the Settings, each by the feature that reads it: the width the inspector was dragged to (`inspector/panelWidth.ts`) and the user's email (`provenance/user.ts`). The gallery's cards and the templates' pictures are memos kept per metamodel (`examples/entries.ts`, `palette/templatePicture.ts`). Everything else is derived from the document on each render, or is one view's React state.
