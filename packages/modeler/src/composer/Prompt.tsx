import { usePalette } from '@modeler/commandPalette/PaletteProvider';
import { composer as s } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';

/** The palette's way in, which names the key that opens it from anywhere (`commandPalette/CommandPalette.tsx`). */
export function Prompt() {
  const { openPalette } = usePalette();
  return (
    <button type="button" className={s.prompt} onClick={() => openPalette()} aria-label="Open command palette" data-testid="composer-prompt">
      <i className={ICONS.search} aria-hidden="true" />
      <span className={s.promptText}>Type <kbd className={s.key}>/</kbd> for commands</span>
    </button>
  );
}
