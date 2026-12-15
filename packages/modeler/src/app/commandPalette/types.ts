export type PaletteCommand = {
  id: string;
  group: string;
  label: string;
  icon: string;
  /** What kind of thing the row shows (an element's type). */
  hint?: string;
  /** Keys that run it from anywhere. */
  keys?: readonly string[];
  /** Extra search terms, for a command whose label lacks the word people look for. */
  keywords?: string;
  /** A bare key that fires only while the search box is empty. */
  shortcut?: string;
  /** Listed only once something is typed: its home is elsewhere (the app menu). */
  searchOnly?: boolean;
  /** With a `family` and no `choice`, it is the family's own command. */
  family?: { id: string; label: string; icon: string };
  choice?: string;
  action: () => void | Promise<unknown>;
};

/** One command, or a family with a chip per choice and its own command where it has one (`Auto Layout`). */
export type PaletteRow = {
  key: string;
  group: string;
  label: string;
  icon: string;
  own?: PaletteCommand;
  choices: PaletteCommand[];
};

/** Folded, a family shares the row of its first command listed; else each command has its own row. */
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

/** In the order the arrow keys walk them. */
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

export function groupRows(rows: readonly PaletteRow[]): Array<[string, PaletteRow[]]> {
  const map = new Map<string, PaletteRow[]>();
  for (const row of rows) {
    if (!map.has(row.group)) map.set(row.group, []);
    map.get(row.group)!.push(row);
  }
  return Array.from(map);
}
