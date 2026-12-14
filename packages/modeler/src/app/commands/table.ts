/**
 * The app's commands, each declared once: its name in a menu, its glyph, its keys, when it is offered, and what it does.
 * The core's are here; a feature gives its own (`commands`, in its `table.ts`), and a view its Show command. The command
 * palette lists them all (`app/commandPalette/menu.ts`), the app menu shows the ones it names (`app/navbar/AppMenu.tsx`),
 * `useCommandKeys` runs their keys, and a button elsewhere (the composer's, the file card's) runs one by its id, under the
 * command's own name where the button says the same thing. A menu's hint is drawn from the first key, never typed.
 *
 * What a command reaches, it reaches through its context, so this table reads no module but data and runs in Node.
 */
import type { DialogId } from '@modeler/app/Dialogs';
import type { ControllerCommand } from '@modeler/features/index.ts';
import { pressesShortcut, shortcutKeys, shortcutLabel, type Shortcut } from '@modeler/app/commands/keys';
import { URLS } from '@modeler/app/constants';
import type { Editor } from '@modeler/app/editor/port';
import { ICONS } from '@modeler/app/icons';
import type { ReportingDocument } from '@modeler/app/feature';
import type { View } from '@modeler/app/feature';
import { contributions, featureViews } from '@modeler/app/features';
import { t } from '@modeler/app/i18n';

/** What a command reads, and the doors it opens (`app/commands/useCommands.ts` builds it). */
export type CommandContext = {
  modeler: Editor;
  isSimulating: boolean;
  /** A simulation is held: it offers Resume and Step instead of Pause. */
  isPaused: boolean;
  /** The file the study is linked to, or was opened from as a copy, if any: Save writes there, and is named for it. */
  fileName?: string;
  /** The reporting documents the plugins in use draw. */
  documents: readonly ReportingDocument[];
  openDialog: (id: DialogId) => void;
  openSettings: () => void;
  openView: (id: string) => void;
  openUrl: (url: string) => void;
  /** Sends a command on the editor's bus (`app/editor/bus.ts`). */
  send: (command: ControllerCommand) => Promise<unknown>;
  /** Writes the study into its linked file; false when nothing was written (`app/diagram/save.ts`). */
  saveLinkedFile: () => Promise<boolean>;
};

type Read<T> = T | ((context: CommandContext) => T);

/**
 * Commands that are choices of one thing (a view to show, a way to lay the study out). Until something is typed the
 * palette lists a family on one row, under its name, with each choice a press away in it.
 */
export type CommandFamily = { id: string; label: string; icon: string };

export type Command = {
  id: string;
  /** The palette's group it is listed under. */
  group: string;
  /** Its name in a menu, in sentence case as every word the app shows, with an ellipsis where it asks for more before
   *  it acts. */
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
  /** The family it is a choice of, if any. */
  family?: CommandFamily;
  /** Its name among its family's choices (`Horizontal`); left out, it is the family's own row (`Auto Layout`). */
  choice?: string;
  /** Offered, in a menu and by its keys, only while this holds. */
  when?: (context: CommandContext) => boolean;
  run: (context: CommandContext) => void | Promise<unknown>;
};

/** The group of the commands whose home is the app menu. */
const MENU_GROUP = 'Studyflow Menu';

const warnOnFailure = (what: string) => (error: unknown) => console.warn(`${what} failed`, error);

export const COMMANDS: readonly Command[] = [
  {
    id: 'new',
    group: MENU_GROUP,
    searchOnly: true,
    // The start page a feature gives (the empty study, every shipped example as a template, the files opened lately),
    // else a blank study at once.
    label: () => (startPage() ? t('New Study...') : t('New Study')),
    icon: ICONS.fileNew,
    keywords: 'example gallery template blank empty recent start',
    run: (context) => (startPage() ? context.openDialog('new') : context.send({ type: 'NewDiagram' })),
  },
  {
    id: 'open',
    group: MENU_GROUP,
    searchOnly: true,
    label: t('Open File...'),
    icon: ICONS.folderOpen,
    // Takes any diagram format, and the foreign ones plugins open, converted on the way in.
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
    id: 'reset-zoom',
    group: 'View',
    label: t('Reset Zoom'),
    icon: ICONS.fullscreen,
    paletteKey: '0',
    run: (context) => context.send({ type: 'ResetZoom' }).catch(warnOnFailure('Zoom to fit')),
  },
];

/** Whether a feature that is on gives the New Study dialog's start page. */
const startPage = () => contributions('dialogs').some(({ id }) => id === 'new');

/** The app menu's commands, a group to each run of rows between its separators. */
export const APP_MENU: readonly (readonly string[])[] = [['new', 'open', 'save-as'], ['settings', 'help']];

/** The views, a choice each of what to show. */
const SHOW: CommandFamily = { id: 'show', label: t('Show'), icon: ICONS.views };

/** A view's Show command, which opens it in the views dialog. */
function showCommand({ id, label, icon, keywords, when, paletteKey }: View): Command {
  return {
    id: `view-${id}`, group: 'View', label: t('Show {label}', { label }), icon, keywords, when, paletteKey,
    family: SHOW, choice: label,
    run: (context) => context.openView(id),
  };
}

/** The palette's groups, in the order it lists them; a command of a group not named here comes after them. */
const GROUPS = [MENU_GROUP, 'Run', 'View'];

/**
 * Every command, in the order the palette lists them: group by group, and in a group the core's, then each feature's
 * in the list's order, then the Show command of each view a feature gives.
 */
export function allCommands(): Command[] {
  const rank = ({ group }: Command) => (GROUPS.includes(group) ? GROUPS.indexOf(group) : GROUPS.length);
  return [...COMMANDS, ...contributions('commands'), ...featureViews().map(showCommand)].sort((a, b) => rank(a) - rank(b));
}

export function commandById(id: string): Command {
  const command = allCommands().find((candidate) => candidate.id === id);
  if (!command) throw new Error(`No command '${id}' (app/commands/table.ts).`);
  return command;
}

/** The commands of `commands` offered now, every command by default, in their order. */
export function offeredCommands(context: CommandContext, commands: readonly Command[] = allCommands()): Command[] {
  return commands.filter((command) => command.when?.(context) ?? true);
}

const read = <T>(value: Read<T>, context: CommandContext): T =>
  typeof value === 'function' ? (value as (context: CommandContext) => T)(context) : value;

type KeyPress = Parameters<typeof pressesShortcut>[0];

/** The command of `commands` offered now that `event` presses, if any: one whose first key it is before one that also takes it. */
export function commandForKey(commands: readonly Command[], context: CommandContext, event: KeyPress): Command | undefined {
  const offered = offeredCommands(context, commands).filter((command) => command.keys?.some((key) => pressesShortcut(event, key)));
  return offered.find((command) => pressesShortcut(event, command.keys![0])) ?? offered[0];
}

/** A command as a menu shows it now: its label, its glyph, its search terms, and its first key, as the hint a menu
 * writes and as the keys the palette draws a cap for each of. */
export function shownCommand(command: Command, context: CommandContext) {
  return {
    id: command.id,
    label: read(command.label, context),
    icon: read(command.icon, context),
    keywords: command.keywords === undefined ? undefined : read(command.keywords, context),
    hint: command.keys?.[0] && shortcutLabel(command.keys[0]),
    keys: command.keys?.[0] && shortcutKeys(command.keys[0]),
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
