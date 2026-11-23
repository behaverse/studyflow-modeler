import { performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { simulation as s } from '@modeler/features/simulation/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The design face's Simulate: a dry run of the study on the canvas. */
export function SimulateButton() {
  const context = useCommandContext();
  return (
    <button type="button" title={t('Simulate the study')} aria-label={t('Simulate')} className={s.play} onClick={() => performCommand(context, 'simulate')}>
      <i className={ICONS.play} aria-hidden="true" />
    </button>
  );
}
