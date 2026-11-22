import { performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { Prompt } from '@modeler/app/composer/Prompt';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The composer's face on a blank study, a first step: the commands, a file to open, or a template to start from. */
export function HomeFace() {
  const context = useCommandContext();
  return (
    <>
      <Prompt />
      <button type="button" className={s.start} onClick={() => performCommand(context, 'open')}>
        <i className={ICONS.folderOpen} aria-hidden="true" />
        {t('Open file')}</button>
      <button type="button" className={s.start} onClick={() => performCommand(context, 'new')}>
        <i className={ICONS.examples} aria-hidden="true" />
        {t('Templates')}</button>
    </>
  );
}
