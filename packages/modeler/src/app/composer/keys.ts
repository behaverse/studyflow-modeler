/** What holds the focus and takes its own keys: a field being typed in, a dialog, a menu. */
const KEY_HOLDERS = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]';

/** Whether a key pressed at `target` belongs to what holds the focus there, so the composer and the palette's `/` leave it alone. */
export function isKeyTaken(target: EventTarget | null): boolean {
  return !!(target as HTMLElement | null)?.closest?.(KEY_HOLDERS);
}
