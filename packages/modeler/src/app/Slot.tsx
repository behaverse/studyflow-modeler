import type { Panel } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';

export function slotFilled(name: Panel['slot']): boolean {
  return contributions('panels').some((panel) => panel.slot === name);
}

export function Slot({ name }: { name: Panel['slot'] }) {
  return <>{contributions('panels').filter((panel) => panel.slot === name).map(({ Panel }, at) => <Panel key={at} />)}</>;
}
