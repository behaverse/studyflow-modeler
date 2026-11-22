import type { ReactNode } from 'react';
import { offeredCommands, performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';

/**
 * A button that runs a command by its id, in words of its own, shown only while the command is offered: so a part may
 * offer a command of a feature it does not need, and shows nothing while that feature is off.
 */
export function CommandButton({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const context = useCommandContext();
  if (!offeredCommands(context).some((command) => command.id === id)) return null;
  return <button type="button" className={className} onClick={() => void performCommand(context, id)}>{children}</button>;
}
