import { performCommand } from '@modeler/commands/table';
import { useCommandContext } from '@modeler/commands/useCommands';
import { Prompt } from '@modeler/composer/Prompt';
import { composer as s } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';
import { t } from '@modeler/i18n';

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
