export type PaletteCommand = {
  id: string;
  group: string;
  label: string;
  icon: string;
  /** Words at the row's end: what kind of thing the row shows (an element's type). */
  hint?: string;
  /** The keys that run it from anywhere, each drawn as a cap at the row's end. */
  keys?: readonly string[];
  /** Extra search terms, for a command whose label lacks the word people look for. */
  keywords?: string;
  /** A bare key that fires only while the search box is empty (see `CommandPalette`'s key handler), drawn as a cap too. */
  shortcut?: string;
  /** Listed only once something is typed: a command with a home of its own elsewhere (the app menu's), found by name. */
  searchOnly?: boolean;
  /** The family it is a choice of (`app/commands/table.ts`), and its name among the choices; with a family and no such
   *  name, it is the family's own row. */
  family?: { id: string; label: string; icon: string };
  choice?: string;
  action: () => void | Promise<unknown>;
};

/**
 * A row of the palette: one command, or a family's, with a chip for each of its choices (`Show`, and the views). A
 * family's row runs the family's own command where it has one (`Auto Layout`); one with none is its choices alone.
 */
export type PaletteRow = {
  key: string;
  group: string;
  label: string;
  icon: string;
  own?: PaletteCommand;
  choices: PaletteCommand[];
};

/**
 * `commands` as rows, in their order. Folded, the commands of a family share the row of the first of them listed;
 * else every command has a row of its own, under its full name, as a search finds it.
 */
export function paletteRows(commands: readonly PaletteCommand[], folded: boolean): PaletteRow[] {
  const rows: PaletteRow[] = [];
  const families = new Map<string, PaletteRow>();
  for (const command of commands) {
    const { family } = command;
    if (!folded || !family) {
      rows.push({ key: command.id, group: command.group, label: command.label, icon: command.icon, own: command, choices: [] });
      continue;
    }
    let row = families.get(family.id);
    if (!row) {
      row = { key: `family-${family.id}`, group: command.group, label: family.label, icon: family.icon, choices: [] };
      families.set(family.id, row);
      rows.push(row);
    }
    if (command.choice === undefined) row.own = command;
    else row.choices.push(command);
  }
  return rows;
}

/** What a press can run in a row, in the order the arrow keys walk them: its own command, then its choices. */
export function targetsOf(row: PaletteRow): PaletteCommand[] {
  return row.own ? [row.own, ...row.choices] : row.choices;
}

export function searchCommands(commands: PaletteCommand[], query: string): PaletteCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  return commands.filter((c) => c.label.toLowerCase().includes(q)
    || c.id.includes(q)
    || c.group.toLowerCase().includes(q)
    || !!c.keywords?.toLowerCase().includes(q));
}

/** Rows under their groups, each group where its first row stands. */
export function groupRows(rows: readonly PaletteRow[]): Array<[string, PaletteRow[]]> {
  const map = new Map<string, PaletteRow[]>();
  for (const row of rows) {
    if (!map.has(row.group)) map.set(row.group, []);
    map.get(row.group)!.push(row);
  }
  return Array.from(map);
}
