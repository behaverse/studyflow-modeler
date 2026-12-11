import { elementLabel } from '@modeler/app/elementLabel';
import { useModeler } from '@modeler/app/useModeler';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The selection as the commands' context: the element's name (a caption's is its element's) with its id on hover,
 * or how many, and a way to let it go. */
export function SelectionChip({ ids }: { ids: readonly string[] }) {
  const modeler = useModeler();
  const picked = modeler.study.get(ids[0]);
  const record = picked?.kind === 'label' && picked.owner ? modeler.study.get(picked.owner) : picked;
  const one = ids.length === 1 ? record : undefined;
  const label = one
    ? elementLabel(one.name, one.extension ?? one.type)
    : t('{count} selected', { count: ids.length });
  return (
    <span className={s.chip}>
      <span className={s.chipLabel} title={one?.id}>{label}</span>
      <button type="button" className={s.chipClear} title={t('Clear the selection')} aria-label={t('Clear the selection')} onClick={() => modeler.canvas.select([])}>
        <i className={ICONS.close} aria-hidden="true" />
      </button>
    </span>
  );
}
