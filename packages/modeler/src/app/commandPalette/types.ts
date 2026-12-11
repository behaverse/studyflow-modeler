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
  action: () => void | Promise<unknown>;
};

export function searchCommands(commands: PaletteCommand[], query: string): PaletteCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  return commands.filter((c) => c.label.toLowerCase().includes(q)
    || c.id.includes(q)
    || c.group.toLowerCase().includes(q)
    || !!c.keywords?.toLowerCase().includes(q));
}

export function groupCommands(commands: PaletteCommand[]): Array<[string, PaletteCommand[]]> {
  const map = new Map<string, PaletteCommand[]>();
  for (const c of commands) {
    if (!map.has(c.group)) map.set(c.group, []);
    map.get(c.group)!.push(c);
  }
  return Array.from(map);
}
