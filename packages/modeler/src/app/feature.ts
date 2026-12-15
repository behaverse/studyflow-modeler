/** What a feature adds; the core never imports one, it reads these points through `contributions` (`app/features.ts`). */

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
  /** Its folder's name, or a plugin's name; Settings' Advanced page lists it by this. */
  id: string;
  /** A few words for that page; a plugin's comes from its `SKILL.md`. */
  description: string;
  /** The features whose code it imports, by id: it is off while any of them is off. */
  needs?: readonly string[];
  /** Runs once the editor exists, in the list's order; returns what stops it. */
  attach?: (editor: Editor) => () => void;
  /** The palette lists them, the app menu shows those with a `menu`, and their keys run them. */
  commands?: Command[];
  /** Listed first in the palette while something is selected. */
  selectionCommands?: ((editor: Editor) => PaletteCommand[])[];
  /** Tabs of the views dialog; a function gives one per item as it is read (a tab per reporting document). */
  views?: (View | (() => View[]))[];
  /** Each opened by its id (`openDialog`); the core's New opens `new` when a feature gives it. */
  dialogs?: { id: string; Dialog: ComponentType<DialogProps> }[];
  panels?: Panel[];
  faces?: ComposerFace[];
  runs?: RunWay[];
  /** Among Save's formats. */
  exports?: ExportFormat[];
  opens?: Opener[];
  settings?: SettingsSection[];
  /** Where Save can put a study besides this machine. */
  destinations?: SaveDestination[];
  documents?: ReportingDocument[];
  /** Examples the New Study dialog shows before All Templates, by file name less `.studyflow.yaml` (`cognitive_battery`). */
  featured?: string[];
  canvasViews?: CanvasView[];
};

export type FeatureModule = { readonly feature: Feature; readonly plugin?: PluginManifest };

/** `home` sits among the composer's home-face buttons, `composer` over whichever face it shows; a slot keeps the list's order. */
export type Panel = { slot: 'left' | 'right' | 'canvas' | 'navbar-end' | 'home' | 'composer'; Panel: ComponentType };

/** A way to run the study; the composer's Run button offers each and repeats the one pressed last. */
export type RunWay = {
  /** One of the feature's own `commands`. */
  command: string;
  /** Why it cannot run now, a line each; a press still reaches the command, which says why. */
  useStops?: () => string[];
};

/** The composer while a feature's mode is on; the mode's tint is the core's. */
export type ComposerFace = { mode: 'simulation' | 'replay'; Face: ComponentType; width: string };

/** A tab of the views dialog, also opened by its Show command. */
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
  /** Told its id, so one component can draw several views. */
  View: ComponentType<{ id: string }>;
};

/** The default export of a plugin's `modeler.ts`; `pluginModules.ts` gives it the plugin's name. */
export type PluginModule = Omit<Feature, 'id' | 'description'> & { description?: string };

export type OpenContext = {
  /** Without its extension. */
  name: string;
  /** The enabled schemas'. */
  metamodel: Metamodel;
  warn(message: string): void;
};

/** Open-only: a foreign file is converted on the way in and never written. */
export type Opener = {
  label: string;
  extension: string;
  mimeType: string;
  /** The file as a `.studyflow.yaml`. */
  toStudyflow(text: string, context: OpenContext): string;
};

/** A document a reporting guideline asks for, drawn from the diagram on demand; the study stores none of it. */
export type ReportingDocument = {
  /** Unique among the plugins: it names the file a download writes (`consort-2025-flow`). */
  id: string;
  /** The guideline that asks for it: `CONSORT 2025`. */
  guideline: string;
  /** The guideline's name for it: `Participant flow`. */
  label: string;
  /** One sentence on what it shows and what it reads off the diagram. */
  description: string;
  /** Drawn from the study as it stands, or why this study has none. */
  draw(modeler: Pick<Editor, 'study'>): { svg: string } | { unavailable: string };
};

/** Shown in the canvas's place, switched beside Flow in the nav bar; it edits the study through its verbs, as the canvas does. */
export type CanvasView = {
  /** Unique among the features. */
  id: string;
  /** Its name on the nav bar's switch. */
  label: string;
  View: ComponentType;
};
