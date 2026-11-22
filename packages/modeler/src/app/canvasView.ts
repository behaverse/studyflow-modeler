/** Which view a feature gives stands in for the canvas (`canvasViews`), by its id; none shows the flow. */

import { cell, useCell } from '@modeler/app/cell';
import type { CanvasView } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';

const shown = cell<string | undefined>(undefined);

export function showCanvasView(id: string | undefined): void {
  shown.set(id);
}

export function useCanvasView(): string | undefined {
  return useCell(shown);
}

/** The view standing in for the canvas now, if one does: a feature that is on gives it. */
export function useShownCanvasView(): CanvasView | undefined {
  const id = useCell(shown);
  return contributions('canvasViews').find((view) => view.id === id);
}
