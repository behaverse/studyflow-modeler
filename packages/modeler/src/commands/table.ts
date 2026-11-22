/**
 * The app's commands, each declared once: its name in a menu, its glyph, its keys, when it is offered, and what it does.
 * The command palette lists them (`commandPalette/menu.ts`), the app menu shows the ones it names (`navbar/AppMenu.tsx`),
 * `useCommandKeys` runs their keys, and a button elsewhere (the composer's, the file card's) runs one by its id, in words
 * of its own. A menu's hint is drawn from the first key, never typed.
 *
 * What a command reaches, it reaches through its context, so this table reads no module but data and runs in Node.
 */
import type { DialogId } from '@modeler/app/Dialogs';
import type { ControllerCommand } from '@modeler/commandBus';
import { pressesShortcut, shortcutLabel, type Shortcut } from '@modeler/commands/keys';
import { URLS } from '@modeler/constants';
import type { Editor } from '@modeler/editor/port';
import { ICONS } from '@modeler/icons';
import { LAYOUT_FORMATS } from '@modeler/layout/commands';
import type { ReportingDocument } from '@modeler/skillModules';
import { VIEWS, type ViewId } from '@modeler/views/store';
import { t } from '@modeler/i18n';

/** What a command reads, and the doors it opens (`commands/useCommands.ts` builds it). */
export type CommandContext = {
  modeler: Editor;
  isSimulating: boolean;
  /** A simulation is held: it offers Resume and Step instead of Pause. */
  isPaused: boolean;
  /** The file the study is linked to, or was opened from as a copy, if any: Save writes there, and is named for it. */
  fileName?: string;
  /** The reporting documents the skills in use draw. */
  documents: readonly ReportingDocument[];
  openDialog: (id: DialogId) => void;
  openSettings: () => void;
  openView: (id: ViewId) => void;
  openUrl: (url: string) => void;
  /** Sends a command on the editor's bus (`commandBus.ts`). */
  send: (command: ControllerCommand) => Promise<unknown>;
  /** The composer's Run press, which asks first when the plan has problems (`composer/run.ts`). */
  pressRun: () => void;
  /** Writes the study into its linked file; false when nothing was written (`diagram/save.ts`). */
  saveLinkedFile: () => Promise<boolean>;
};

type Read<T> = T | ((context: CommandContext) => T);

export type Command = {
  id: string;
  /** The palette's group it is listed under. */
  group: string;
  /** Its name in a menu, in Title Case. */
  label: Read<string>;
  icon: Read<string>;
  /** Extra search terms, for a command whose label lacks the word people look for. */
  keywords?: Read<string>;
  /** The keys that run it from anywhere; a menu shows the first. */
  keys?: readonly Shortcut[];
  /** A bare key that runs it while the palette is open on an empty search. */
  paletteKey?: string;
  /** Listed in the palette only once something is typed: its home is the app menu, and it is found there by name. */
  searchOnly?: boolean;
  /** Offered, in a menu and by its keys, only while this holds. */
  when?: (context: CommandContext) => boolean;
  run: (context: CommandContext) => void | Promise<unknown>;
};

/** The group of the commands whose home is the app menu. */
const MENU_GROUP = 'Studyflow menu';

const warnOnFailure = (what: string) => (error: unknown) => console.warn(`${what} failed`, error);

export const COMMANDS: readonly Command[] = [
  {
    id: 'new',
    group: MENU_GROUP,
    searchOnly: true,
    label: t('New...'),
    icon: ICONS.fileNew,
    // The start page: the empty study, every shipped example as a template, and the files opened lately.
    keywords: 'example gallery template blank empty recent start',
    run: (context) => context.openDialog('gallery'),
  },
  {
    id: 'open',
    group: MENU_GROUP,
    searchOnly: true,
    label: t('Open File...'),
    icon: ICONS.folderOpen,
    // Takes any diagram format, and the foreign ones skills open, converted on the way in.
    run: (context) => context.openDialog('open'),
  },
  {
    id: 'save-as',
    group: MENU_GROUP,
    searchOnly: true,
    label: t('Save As...'),
    icon: ICONS.save,
    // Format and destination live here; this is where an unlinked study gets its file.
    keys: [{ key: 's', mod: true, shift: true }, { key: 's', mod: true }],
    keywords: 'export download publish png svg tiff yaml bpmn copy',
    run: (context) => context.openDialog('save'),
  },
  {
    id: 'save',
    group: MENU_GROUP,
    searchOnly: true,
    label: (context) => t('Save {fileName}', { fileName: context.fileName ?? '' }),
    icon: ICONS.save,
    keys: [{ key: 's', mod: true }],
    keywords: 'overwrite write file',
    // Nothing to write to until a file is opened or linked, so until then Save As is the only save, and ⌘S is its key.
    when: (context) => !!context.fileName,
    // Writes straight back into the linked file, or downloads the copy under its name, no dialog, unless nothing could
    // be written.
    run: async (context) => {
      if (!(await context.saveLinkedFile())) context.openDialog('save');
    },
  },
  {
    id: 'settings',
    group: MENU_GROUP,
    searchOnly: true,
    label: t('Settings'),
    icon: ICONS.gear,
    keywords: 'app preferences',
    run: (context) => context.openSettings(),
  },
  {
    id: 'help',
    group: MENU_GROUP,
    searchOnly: true,
    label: t('Help'),
    icon: ICONS.help,
    keywords: 'docs documentation manual guide',
    run: (context) => context.openUrl(URLS.docs),
  },

  {
    id: 'run',
    group: 'Run',
    label: t('Run'),
    icon: ICONS.run,
    // The composer's own press: it asks first when the plan has problems, and claims the runner's tab in this gesture.
    run: (context) => context.pressRun(),
  },
  {
    id: 'simulate',
    group: 'Run',
    label: (context) => (context.isSimulating ? t('Stop Simulation') : t('Start Simulation')),
    icon: (context) => (context.isSimulating ? ICONS.stop : ICONS.simulate),
    run: (context) => context.send({ type: 'ToggleSimulation' }),
  },
  {
    id: 'simulation-pause',
    group: 'Run',
    label: (context) => (context.isPaused ? t('Resume Simulation') : t('Pause Simulation')),
    icon: (context) => (context.isPaused ? ICONS.play : ICONS.pause),
    keys: [{ key: ' ' }],
    when: (context) => context.isSimulating,
    run: (context) => context.send({ type: 'PauseSimulation' }),
  },
  {
    id: 'simulation-step',
    group: 'Run',
    label: t('Step Simulation'),
    icon: ICONS.chevronRight,
    keys: [{ key: 'ArrowRight' }],
    when: (context) => context.isSimulating,
    // A step plays on from a hold: from a running simulation it holds first.
    run: (context) => {
      if (!context.modeler.simulation.isPaused()) context.modeler.simulation.pause();
      return context.send({ type: 'StepSimulation' });
    },
  },

  {
    id: 'reset-zoom',
    group: 'View',
    label: t('Reset Zoom'),
    icon: ICONS.fullscreen,
    paletteKey: '0',
    run: (context) => context.send({ type: 'ResetZoom' }).catch(warnOnFailure('Zoom to fit')),
  },
  ...LAYOUT_FORMATS.map(({ format, label, icon, keywords }): Command => ({
    id: `auto-layout-${format}`,
    group: 'View',
    label,
    icon,
    keywords,
    run: (context) => context.send({ type: 'AutoLayout', format }).catch(warnOnFailure('Auto layout')),
  })),
  ...VIEWS.map(({ id, label, icon, keywords }): Command => ({
    id: `view-${id}`,
    group: 'View',
    label: t('Show {label}', { label }),
    icon,
    keywords,
    // `p` on a selected element opens its provenance alone (`commandPalette/CommandPalette.tsx`).
    paletteKey: id === 'provenance' ? 'p' : undefined,
    run: (context) => context.openView(id),
  })),
  {
    id: 'view-manuscript',
    group: 'View',
    label: t('View as Manuscript...'),
    icon: ICONS.manuscript,
    keywords: 'figure svg png drawio paper export',
    run: (context) => context.openDialog('manuscript'),
  },
  {
    id: 'view-reporting',
    group: 'View',
    label: t('View as Reporting Diagram...'),
    icon: ICONS.reporting,
    // Found by the guideline and document names the skills in use give.
    keywords: (context) => `guideline ${context.documents.map((document) => `${document.guideline} ${document.label}`).join(' ')}`,
    // Offered only while a skill in use draws a reporting document.
    when: (context) => context.documents.length > 0,
    run: (context) => context.openDialog('reporting'),
  },
];

/** The app menu's commands, a group to each run of rows between its separators. */
export const APP_MENU: readonly (readonly string[])[] = [['new', 'open', 'save-as'], ['settings', 'help']];

export function commandById(id: string): Command {
  const command = COMMANDS.find((candidate) => candidate.id === id);
  if (!command) throw new Error(`No command '${id}' (commands/table.ts).`);
  return command;
}

/** The commands offered now, in the table's order. */
export function offeredCommands(context: CommandContext): Command[] {
  return COMMANDS.filter((command) => command.when?.(context) ?? true);
}

const read = <T>(value: Read<T>, context: CommandContext): T =>
  typeof value === 'function' ? (value as (context: CommandContext) => T)(context) : value;

type KeyPress = Parameters<typeof pressesShortcut>[0];

/** The offered command `event` presses, if any: one whose first key it is before one that also takes it. */
export function commandForKey(context: CommandContext, event: KeyPress): Command | undefined {
  const offered = offeredCommands(context).filter((command) => command.keys?.some((key) => pressesShortcut(event, key)));
  return offered.find((command) => pressesShortcut(event, command.keys![0])) ?? offered[0];
}

/** A command as a menu shows it now: its label, its glyph, its search terms, and its first key as the hint. */
export function shownCommand(command: Command, context: CommandContext) {
  return {
    id: command.id,
    label: read(command.label, context),
    icon: read(command.icon, context),
    keywords: command.keywords === undefined ? undefined : read(command.keywords, context),
    hint: command.keys?.[0] && shortcutLabel(command.keys[0]),
  };
}

/** The hint a button may add to its own words, as `Pause (Space)`. */
export function commandHint(id: string): string | undefined {
  const [key] = commandById(id).keys ?? [];
  return key && shortcutLabel(key);
}

export function performCommand(context: CommandContext, id: string): void | Promise<unknown> {
  return commandById(id).run(context);
}
