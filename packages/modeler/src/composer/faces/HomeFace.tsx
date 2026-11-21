import { useDialogs } from '@modeler/app/Dialogs';
import { Prompt } from '@modeler/composer/Prompt';
import { composer as s } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';

/** The composer's face on a blank study, a first step: the commands, a file to open, or a template to start from. */
export function HomeFace() {
  const { openDialog } = useDialogs();
  return (
    <>
      <Prompt />
      <button type="button" className={s.start} onClick={() => openDialog('open')}>
        <i className={ICONS.folderOpen} aria-hidden="true" />
        Open file
      </button>
      <button type="button" className={s.start} onClick={() => openDialog('gallery')}>
        <i className={ICONS.examples} aria-hidden="true" />
        Templates
      </button>
    </>
  );
}
