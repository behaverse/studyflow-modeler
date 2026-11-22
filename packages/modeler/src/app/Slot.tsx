import type { Panel } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';

/** Whether a feature that is on gives the slot `name` a panel, so its place is drawn. */
export function slotFilled(name: Panel['slot']): boolean {
  return contributions('panels').some((panel) => panel.slot === name);
}

/** The panels the features that are on give the slot `name`, in the list's order. */
export function Slot({ name }: { name: Panel['slot'] }) {
  return <>{contributions('panels').filter((panel) => panel.slot === name).map(({ Panel }, at) => <Panel key={at} />)}</>;
}
