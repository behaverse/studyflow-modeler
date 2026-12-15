const KEY_HOLDERS = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]';

/** Such a target keeps its own keys: the composer's Esc and the palette's `/` leave them alone. */
export function isKeyTaken(target: EventTarget | null): boolean {
  return !!(target as HTMLElement | null)?.closest?.(KEY_HOLDERS);
}
