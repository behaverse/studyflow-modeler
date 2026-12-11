import { commandById, performCommand, shownCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { Prompt } from '@modeler/app/composer/Prompt';
import { Slot } from '@modeler/app/Slot';
import { composer as s } from '@modeler/app/composer/styles';

/** The composer's face on a blank study, a first step: the commands, a file to open, under the name the app menu gives
 * that command, or what the features place here (a template to start from). */
export function HomeFace() {
  const context = useCommandContext();
  const open = shownCommand(commandById('open'), context);
  return (
    <>
      <Prompt />
      <button type="button" className={s.start} onClick={() => performCommand(context, open.id)}>
        <i className={open.icon} aria-hidden="true" />
        {open.label}</button>
      <Slot name="home" />
    </>
  );
}
