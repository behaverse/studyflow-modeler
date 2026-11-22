import { useModeler } from '@modeler/app/useModeler';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The selection as the commands' context: its id, or how many, and a way to let it go. */
export function SelectionChip({ ids }: { ids: readonly string[] }) {
  const modeler = useModeler();
  const label = ids.length === 1 ? ids[0] : `${ids.length} selected`;
  return (
    <span className={s.chip}>
      <span className={s.chipLabel}>{label}</span>
      <button type="button" className={s.chipClear} title={t('Clear the selection')} aria-label={t('Clear the selection')} onClick={() => modeler.canvas.select([])}>
        <i className={ICONS.close} aria-hidden="true" />
      </button>
    </span>
  );
}
