import { usePalette } from '@modeler/app/commandPalette/PaletteProvider';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The palette's way in, which names the key that opens it from anywhere (`app/commandPalette/CommandPalette.tsx`). */
export function Prompt() {
  const { openPalette } = usePalette();
  return (
    <button type="button" className={s.prompt} onClick={() => openPalette()} aria-label={t('Open Command Palette')} data-testid="composer-prompt">
      <i className={ICONS.search} aria-hidden="true" />
      <span className={s.promptText}>{t('Type {key} for commands', { key: <kbd className={s.key}>/</kbd> })}</span>
    </button>
  );
}
