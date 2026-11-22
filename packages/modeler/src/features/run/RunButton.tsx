import { performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The design face's Run: one press wherever it is pressed (`run.ts`), which asks first when the plan has problems. */
export function RunButton() {
  const context = useCommandContext();
  return (
    <button type="button" title={t('Open this study in the runner')} className={s.run} onClick={() => performCommand(context, 'run')}>
      {t('Run')}<i className={ICONS.openOut} aria-hidden="true" />
    </button>
  );
}
