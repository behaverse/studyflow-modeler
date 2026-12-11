import { performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The home face's Templates: the New Study dialog's start page, a template to start a blank study from. On a blank
 * study the button names what the person is after there, the templates, not the command that opens the dialog. */
export function TemplatesButton() {
  const context = useCommandContext();
  return (
    <button type="button" className={s.start} onClick={() => performCommand(context, 'new')}>
      <i className={ICONS.examples} aria-hidden="true" />
      {t('Templates')}</button>
  );
}
