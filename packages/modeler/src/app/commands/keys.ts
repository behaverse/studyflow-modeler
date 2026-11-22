/**
 * A command's keys (`app/commands/table.ts`): `useCommandKeys` listens for them, and a menu shows the first as the command's
 * hint, so a key and its hint cannot part.
 */
import { MOD_LABEL } from '@modeler/app/constants';

export type Shortcut = {
  /** The key as `KeyboardEvent.key` names it, a letter in lower case: `s`, `' '`, `ArrowRight`. */
  key: string;
  /** ⌘ on a Mac, Ctrl elsewhere. */
  mod?: boolean;
  shift?: boolean;
};

// Structural, so both React's synthetic events and the window's KeyboardEvents fit.
type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

const KEY_LABELS: Record<string, string> = { ' ': 'Space', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓' };

/** What a menu shows for `shortcut`: `⌘⇧S` (`Ctrl+⇧S` off a Mac), `Space`, `→`. */
export function shortcutLabel({ key, mod, shift }: Shortcut): string {
  return `${mod ? MOD_LABEL : ''}${shift ? '⇧' : ''}${KEY_LABELS[key] ?? key.toUpperCase()}`;
}

/** Whether `event` is `shortcut` pressed, with its modifiers and no others. */
export function pressesShortcut(event: KeyPress, { key, mod = false, shift = false }: Shortcut): boolean {
  if (event.metaKey || event.ctrlKey ? !mod : mod) return false;
  if (event.shiftKey !== shift || event.altKey) return false;
  return event.key.toLowerCase() === key.toLowerCase();
}
