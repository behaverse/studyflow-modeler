/** Which skill's view stands in for the canvas (`CanvasView`, `skillModules.ts`), by its id; none shows the flow. */

import { cell, useCell } from '@modeler/app/cell';

const shown = cell<string | undefined>(undefined);

export function showCanvasView(id: string | undefined): void {
  shown.set(id);
}

export function useCanvasView(): string | undefined {
  return useCell(shown);
}
