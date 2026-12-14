/**
 * What a feature adds to the app. The core never imports a feature: it reads each point here over the features that
 * are on (`contributions`, `app/features.ts`). The app's own features are the folders of `src/features/`, each listed
 * once in `features/index.ts`; a plugin's `modeler.ts` gives the points it adds (`PluginModule`), and `pluginModules.ts`
 * makes it a feature named after the plugin.
 */

import type { ComponentType } from 'react';
import type { Metamodel } from '@core/model/metamodel';
import type { PluginManifest } from '@core/notation/plugin';
import type { Command, CommandContext } from '@modeler/app/commands/table';
import type { PaletteCommand } from '@modeler/app/commandPalette/types';
import type { DialogProps } from '@modeler/app/Dialogs';
import type { ExportFormat } from '@modeler/app/diagram/formats';
import type { Editor } from '@modeler/app/editor/port';
import type { SaveDestination } from '@modeler/app/export/destinations';
import type { SettingsSection } from '@modeler/app/settings/sections';

export type Feature = {
  /** Its folder's name, which Settings' Advanced page shows it by; a plugin's, the plugin's name. */
  id: string;
  /** What it gives, in a few words on its line of that page; a plugin's, its `SKILL.md`'s. */
  description: string;
  /** The features whose code it imports, by id: it is off while any of them is off. */
  needs?: readonly string[];
  /** What it runs on the editor once the app has one (`app/boot.ts`), in the list's order; answers what stops it. */
  attach?: (editor: Editor) => () => void;
  /** Its commands: the command palette lists them, the app menu shows those with a `menu`, and their keys run them. */
  commands?: Command[];
  /** What the command palette lists first while something is selected: commands on the selection. */
  selectionCommands?: ((editor: Editor) => PaletteCommand[])[];
  /** Its tabs of the views dialog, each with the Show command that opens it: a view, or what lists several as they are
   *  read, where it gives one for each of something (a tab a reporting document). */
  views?: (View | (() => View[]))[];
  /** Its dialogs, each opened by its id (`openDialog`); the core's New opens `new` while a feature gives it. */
  dialogs?: { id: string; Dialog: ComponentType<DialogProps> }[];
  /** Its components, each where the app places its slot. */
  panels?: Panel[];
  /** The composer while a mode it runs is on. */
  faces?: ComposerFace[];
  /** The ways it runs the study, which the composer's Run button offers. */
  runs?: RunWay[];
  /** The projections it writes, among Save's formats. */
  exports?: ExportFormat[];
  /** The foreign formats it opens. */
  opens?: Opener[];
  /** What the inspector shows below an element's fields, in one of its sections. */
  sections?: InspectorSection[];
  /** Its pages of Settings. */
  settings?: SettingsSection[];
  /** The places "Save" can send a study besides this machine. */
  destinations?: SaveDestination[];
  /** The reporting documents it draws. */
  documents?: ReportingDocument[];
  /** A plugin's examples the New Study dialog shows before All Templates is pressed, each by its file's name less
   * `.studyflow.yaml`: `cognitive_battery`. */
  featured?: string[];
  /** The views it shows in the canvas's place. */
  canvasViews?: CanvasView[];
};

/** A feature as boot is handed it: the object, the module whose `runX` exports handle bus command `X` if any, and the
 * manifest of the plugin it is, for one of a plugin's. */
export type FeatureModule = { readonly feature: Feature; readonly bus?: object; readonly plugin?: PluginManifest };

/**
 * Where a feature's component stands: at the left edge (`left`), at the right edge (`right`), over the canvas
 * (`canvas`), at the end of the nav bar (`navbar-end`), among the buttons of the composer's home face (`home`) or design
 * face (`design`, before Run), or in the composer itself, over whichever face it shows (`composer`). A slot draws its
 * panels in the list's order.
 */
export type Panel = { slot: 'left' | 'right' | 'canvas' | 'navbar-end' | 'home' | 'design' | 'composer'; Panel: ComponentType };

/**
 * A way to run the study (a dry run on the canvas, a run in the runner). The composer's Run button offers each in its
 * menu, under its command's name and glyph, and repeats the one pressed last.
 */
export type RunWay = {
  /** The command that runs it, one of the feature's own (`commands`). */
  command: string;
  /** What stops it now, a line each, read as it changes. The button says so in its place; a press still reaches the
   *  command, which shows why. */
  useStops?: () => string[];
};

/** The composer while a mode a feature runs is on: what the bar holds, and its width. The mode's tint is the core's. */
export type ComposerFace = { mode: 'simulation' | 'replay'; Face: ComponentType; width: string };

/** A view of the study, a tab of the views dialog: one at a time, and each opened by its Show command too. */
export type View = {
  id: string;
  /** Its tab's name, and its Show command's (`Show Schedule`). */
  label: string;
  icon: string;
  /** Search terms for its Show command, for words its label lacks. */
  keywords: string | ((context: CommandContext) => string);
  /** Offered, as a tab and as its Show command, only while this holds. */
  when?: (context: CommandContext) => boolean;
  /** A bare key that opens it while the command palette is open on an empty search. */
  paletteKey?: string;
  /** What the tab shows; it is told which view it is, for a feature that draws several with one. */
  View: ComponentType<{ id: string }>;
};

/** The default export of a plugin's `modeler.ts`: what it adds, which `pluginModules.ts` names after the plugin, and
 * described in a few words for Settings, where a plugin that brings a schema is described by its schema instead. */
export type PluginModule = Omit<Feature, 'id' | 'description'> & { description?: string };

/** The context "Open" passes to a plugin that converts a foreign file. */
export type OpenContext = {
  /** The file's name without its extension, for naming what it becomes. */
  name: string;
  /** The metamodel of the enabled schemas, to spell the study with. */
  metamodel: Metamodel;
  /** Tell the user what the conversion changed. */
  warn(message: string): void;
};

/** A foreign format a plugin opens. Nothing writes one: "Open" converts it to BPMN XML on the way in. */
export type Opener = {
  label: string;
  extension: string;
  mimeType: string;
  /** The file as a `.studyflow.yaml`. */
  toStudyflow(text: string, context: OpenContext): string;
};

/**
 * A document a reporting guideline asks for, such as a participant flow or a schedule of visits. A plugin draws it
 * from the diagram, and the views dialog shows the drawing, a tab a document. The study stores none of it.
 */
export type ReportingDocument = {
  /** Unique among the plugins: it names the file a download writes (`consort-2025-flow`). */
  id: string;
  /** The guideline that asks for it: `CONSORT 2025`. */
  guideline: string;
  /** The guideline's name for it: `Participant flow`. */
  label: string;
  /** One sentence on what it shows and what it reads off the diagram. */
  description: string;
  /** The picture, drawn from the study as it stands, or the sentence saying why this study has none. */
  draw(modeler: Pick<Editor, 'study'>): { svg: string } | { unavailable: string };
};

/**
 * A view of the study shown in the canvas's place, switched in the nav bar beside Flow. It reads the study and edits it
 * through the commands the canvas uses.
 */
export type CanvasView = {
  /** Unique among the features. */
  id: string;
  /** Its name on the nav bar's switch. */
  label: string;
  View: ComponentType;
};

/** What a section of the inspector shows below its attribute fields, for the element it applies to. */
export type InspectorSection = {
  /** Unique among them. */
  name: string;
  /** The category, as the schemas name it, whose section shows it. */
  category: string;
  Section: ComponentType<{ element: any }>;
};
