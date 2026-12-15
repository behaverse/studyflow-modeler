import { performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** Named for what a person is after on a blank study, the templates, not for the New command it runs. */
export function TemplatesButton() {
  const context = useCommandContext();
  return (
    <button type="button" className={s.start} onClick={() => performCommand(context, 'new')}>
      <i className={ICONS.examples} aria-hidden="true" />
      {t('Templates')}</button>
  );
}
