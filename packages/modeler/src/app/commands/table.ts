/** A command reaches the app only through its context, so this table imports nothing but data and runs in Node. */
import type { DialogId } from '@modeler/app/Dialogs';
import { pressesShortcut, shortcutKeys, shortcutLabel, type Shortcut } from '@modeler/app/commands/keys';
import { URLS } from '@modeler/app/constants';
import type { Editor } from '@modeler/app/editor/port';
import { ICONS } from '@modeler/app/icons';
import type { ReportingDocument } from '@modeler/app/feature';
import type { View } from '@modeler/app/feature';
import { contributions, featureViews } from '@modeler/app/features';
import { t } from '@modeler/app/i18n';

/** Built by `useCommandContext`. */
export type CommandContext = {
  modeler: Editor;
  isSimulating: boolean;
  /** A simulation is held: it offers Resume and Step instead of Pause. */
  isPaused: boolean;
  /** The linked file, or the one opened as a copy: Save writes there and is named for it. */
  fileName?: string;
  documents: readonly ReportingDocument[];
  openDialog: (id: DialogId) => void;
  openSettings: () => void;
  openView: (id: string) => void;
  openUrl: (url: string) => void;
  newStudy: () => Promise<unknown>;
  /** False when nothing was written. */
  saveLinkedFile: () => Promise<boolean>;
};

type Read<T> = T | ((context: CommandContext) => T);

/** Choices of one thing (a view to show, a layout); the palette lists a family on one row until something is typed. */
export type CommandFamily = { id: string; label: string; icon: string };

export type Command = {
  id: string;
  group: string;
  /** Title case, with an ellipsis where it asks for more before it acts. */
  label: Read<string>;
  icon: Read<string>;
  /** Extra search terms, for a command whose label lacks the word people look for. */
  keywords?: Read<string>;
  /** The keys that run it from anywhere; a menu shows the first. */
  keys?: readonly Shortcut[];
  /** A bare key that runs it while the palette is open on an empty search. */
  paletteKey?: string;
  /** Listed in the palette only once something is typed: its home is the app menu. */
  searchOnly?: boolean;
  family?: CommandFamily;
  /** Its name among its family's choices (`Horizontal`); left out, it is the family's own row (`Auto Layout`). */
  choice?: string;
  /** Offered, in a menu and by its keys, only while this holds. */
  when?: (context: CommandContext) => boolean;
  run: (context: CommandContext) => void | Promise<unknown>;
};

const MENU_GROUP = 'Studyflow Menu';

export const COMMANDS: readonly Command[] = [
  {
    id: 'new',
    group: MENU_GROUP,
    searchOnly: true,
    label: () => (startPage() ? t('New Study...') : t('New Study')),
    icon: ICONS.fileNew,
    keywords: 'example gallery template blank empty recent start',
    run: (context) => (startPage() ? context.openDialog('new') : context.newStudy()),
  },
  {
    id: 'open',
    group: MENU_GROUP,
    searchOnly: true,
    label: t('Open File...'),
    icon: ICONS.folderOpen,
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
    // Until a file is opened or linked, Save As takes ⌘S.
    when: (context) => !!context.fileName,
    // Falls back to the dialog only when nothing could be written.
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
    run: (context) => { context.modeler.canvas.zoom('fit'); },
  },
];

const startPage = () => contributions('dialogs').some(({ id }) => id === 'new');

/** A group per run of rows between separators. */
export const APP_MENU: readonly (readonly string[])[] = [['new', 'open', 'save-as'], ['settings', 'help']];

const SHOW: CommandFamily = { id: 'show', label: t('Show'), icon: ICONS.views };

function showCommand({ id, label, icon, keywords, when, paletteKey }: View): Command {
  return {
    id: `view-${id}`, group: 'View', label: t('Show {label}', { label }), icon, keywords, when, paletteKey,
    family: SHOW, choice: label,
    run: (context) => context.openView(id),
  };
}

/** A group not named here comes after these. */
const GROUPS = [MENU_GROUP, 'Run', 'View'];

/** The sort is stable: in a group the core's come first, then each feature's, then the views' Show commands. */
export function allCommands(): Command[] {
  const rank = ({ group }: Command) => (GROUPS.includes(group) ? GROUPS.indexOf(group) : GROUPS.length);
  return [...COMMANDS, ...contributions('commands'), ...featureViews().map(showCommand)].sort((a, b) => rank(a) - rank(b));
}

export function commandById(id: string): Command {
  const command = allCommands().find((candidate) => candidate.id === id);
  if (!command) throw new Error(`No command '${id}' (app/commands/table.ts).`);
  return command;
}

export function offeredCommands(context: CommandContext, commands: readonly Command[] = allCommands()): Command[] {
  return commands.filter((command) => command.when?.(context) ?? true);
}

const read = <T>(value: Read<T>, context: CommandContext): T =>
  typeof value === 'function' ? (value as (context: CommandContext) => T)(context) : value;

type KeyPress = Parameters<typeof pressesShortcut>[0];

/** A command whose first key this is wins over one that also takes it. */
export function commandForKey(commands: readonly Command[], context: CommandContext, event: KeyPress): Command | undefined {
  const offered = offeredCommands(context, commands).filter((command) => command.keys?.some((key) => pressesShortcut(event, key)));
  return offered.find((command) => pressesShortcut(event, command.keys![0])) ?? offered[0];
}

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

/** For a button's own words, as `Pause (Space)`. */
export function commandHint(id: string): string | undefined {
  const [key] = commandById(id).keys ?? [];
  return key && shortcutLabel(key);
}

export function performCommand(context: CommandContext, id: string): void | Promise<unknown> {
  return commandById(id).run(context);
}
