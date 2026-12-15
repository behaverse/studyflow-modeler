import type { ReactNode } from 'react';
import { offeredCommands, performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';

/** Shown only while its command is offered, so a part can name a command of a feature it does not need. */
export function CommandButton({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const context = useCommandContext();
  if (!offeredCommands(context).some((command) => command.id === id)) return null;
  return <button type="button" className={className} onClick={() => void performCommand(context, id)}>{children}</button>;
}
