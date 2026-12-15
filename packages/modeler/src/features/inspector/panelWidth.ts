/* Widths are px at the base scale, times `--ui-scale` where read, as the contents are rem-sized; px because the drag is. */

import { numberCodec, persisted, STORAGE_KEYS } from '@core/storage';
import { uiScale } from '@modeler/app/ui/scale';

export const DEFAULT_PANEL_WIDTH = 288;

export const MIN_PANEL_WIDTH = 240;

const HARD_MAX_PANEL_WIDTH = 720;

/** A palette, plus room to draw in. */
const ROOM_FOR_CANVAS = 320;

export function maxPanelWidth(viewportWidth: number): number {
  const scale = uiScale();
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return HARD_MAX_PANEL_WIDTH * scale;

  const roomForCanvas = viewportWidth - ROOM_FOR_CANVAS * scale;
  return Math.max(MIN_PANEL_WIDTH * scale, Math.min(HARD_MAX_PANEL_WIDTH * scale, viewportWidth / 2, roomForCanvas));
}

export function clampPanelWidth(width: number, viewportWidth: number): number {
  if (!Number.isFinite(width)) return DEFAULT_PANEL_WIDTH * uiScale();
  return Math.round(Math.min(Math.max(width, MIN_PANEL_WIDTH * uiScale()), maxPanelWidth(viewportWidth)));
}

export function defaultPanelWidth(): number {
  return Math.round(DEFAULT_PANEL_WIDTH * uiScale());
}

/** Stored at the base scale, so a panel widened by a third on a laptop opens a third wider on a 4K screen. */
export function fromStoredWidth(stored: number | undefined): number {
  return (stored ?? DEFAULT_PANEL_WIDTH) * uiScale();
}

export function toStoredWidth(width: number): number {
  return Math.round(width / uiScale());
}

const widthStore = persisted<number>(STORAGE_KEYS.inspectorWidth, numberCodec, 0);

/** None until the panel is first dragged. */
export function loadInspectorWidth(): number | undefined {
  return widthStore.peek();
}

export function saveInspectorWidth(width: number): void {
  widthStore.save(width);
}
