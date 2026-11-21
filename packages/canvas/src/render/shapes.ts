/**
 * Shape silhouettes, drawn in the element's local frame (origin `0,0`). Each drawer
 * appends to `parent` and returns the primary outline element.
 */

import { BPMN } from '@core/constants.ts';
import { extensionTypeOf, heldAttribute } from '@core/model/index.ts';
import { categoryOf, dataObjectFold, dataStoreRim, PARTICIPANT_BAND } from '@core/document/outline.ts';
import { isElement, type Element } from '@core/model/index.ts';
import { isDataOperation } from '@core/model/parameters.ts';
import type { TypeCatalog } from '@core/notation/index.ts';

import type { SceneNode } from '@canvas/study/scene.ts';
import { isCollapsed } from '@canvas/study/tree.ts';
import { appendNew } from '@canvas/render/svg.ts';

/** The bottom-centre markers an activity draws, in BPMN's order; `catalog` says which schema types are instruments, which a
 * function marker leaves alone. A pool's own marker is `participantInstances`. */
export function activityMarkers(catalog: TypeCatalog, node: SceneNode): string[] {
  if (categoryOf(node.type) !== 'task') return [];
  const element = node.element;
  const markers: string[] = [];
  const checklist = heldAttribute(element, 'checklist');
  if (typeof checklist === 'string' && checklist.trim()) markers.push('checklist');
  if (isDataOperation(catalog, extensionTypeOf(element), heldAttribute(element, 'implementation'))) markers.push('function');
  if (isCollapsed(node)) markers.push('subprocess');
  if (node.type === BPMN.AdHocSubProcess) markers.push('adhoc');
  if (element.isForCompensation === true) markers.push('compensation');
  const loop = element.loopCharacteristics;
  if (isElement(loop)) {
    markers.push(loop.type !== BPMN.MultiInstanceLoopCharacteristics ? 'loop' : loop.isSequential === true ? 'sequential' : 'parallel');
  }
  return markers;
}

/**
 * How many instances of a pool's process run: BPMN's `participantMultiplicity/@maximum`, 1 by default.
 * More than one is marked like a parallel multi-instance activity, but in the pool's title band.
 */
export function participantInstances(element: Element | undefined): number {
  const multiplicity = element?.participantMultiplicity;
  const maximum = isElement(multiplicity) ? multiplicity.maximum : undefined;
  return typeof maximum === 'number' && maximum > 0 ? maximum : 1;
}

export interface ShapeStyle {
  stroke: string;
  fill: string;
}

export const CORNER_RADIUS = 12;
export const STROKE_WIDTH = 1.5;

export type EventKind = 'start' | 'end' | 'intermediateThrow' | 'intermediateCatch' | 'boundary';

function eventRadius(w: number, h: number): number {
  return Math.max(0, Math.round((w + h) / 4));
}

/** Start: a ring. End: a ring with a filled centre. Intermediate/boundary: a double ring, `dashed` for a boundary
 * event that leaves its activity running, as BPMN draws one that does not interrupt. */
export function drawEvent(parent: SVGElement, w: number, h: number, style: ShapeStyle, kind: EventKind, dashed = false): SVGElement {
  const cx = w / 2;
  const cy = h / 2;
  const r = eventRadius(w, h);
  const dash = dashed ? '4,3' : null;
  // An end event is the same disc as a start event, drawn with a heavy ring.
  const ring = kind === 'end' ? STROKE_WIDTH * 2.5 : STROKE_WIDTH;
  const outer = appendNew(parent, 'circle', {
    cx, cy, r: kind === 'end' ? r - (ring - STROKE_WIDTH) / 2 : r,
    fill: style.fill, stroke: style.stroke, 'stroke-width': ring, 'stroke-dasharray': dash,
  });
  if (kind !== 'start' && kind !== 'end') {
    appendNew(parent, 'circle', {
      cx, cy, r: Math.max(0, r - 4), fill: 'none', stroke: style.stroke, 'stroke-width': STROKE_WIDTH, 'stroke-dasharray': dash,
    });
  }
  return outer;
}

export function drawTask(parent: SVGElement, w: number, h: number, style: ShapeStyle, thick = false): SVGElement {
  return appendNew(parent, 'rect', {
    x: 0, y: 0, width: w, height: h, rx: CORNER_RADIUS, ry: CORNER_RADIUS,
    fill: style.fill, stroke: style.stroke, 'stroke-width': thick ? STROKE_WIDTH * 2 : STROKE_WIDTH,
  });
}

export function drawDiamond(parent: SVGElement, w: number, h: number, style: ShapeStyle): SVGElement {
  const cx = w / 2;
  const cy = h / 2;
  return appendNew(parent, 'polygon', {
    points: `${cx},0 ${w},${cy} ${cx},${h} 0,${cy}`,
    fill: style.fill, stroke: style.stroke, 'stroke-width': STROKE_WIDTH,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  });
}

export function drawDataObject(parent: SVGElement, w: number, h: number, style: ShapeStyle): SVGElement {
  const fold = dataObjectFold(w, h);
  const body = appendNew(parent, 'path', {
    d: `M0,0 L${w - fold},0 L${w},${fold} L${w},${h} L0,${h} Z`,
    fill: style.fill, stroke: style.stroke, 'stroke-width': STROKE_WIDTH, 'stroke-linejoin': 'round',
  });
  appendNew(parent, 'path', {
    d: `M${w - fold},0 L${w - fold},${fold} L${w},${fold}`,
    fill: 'none', stroke: style.stroke, 'stroke-width': STROKE_WIDTH, 'stroke-linejoin': 'round',
  });
  return body;
}

export function drawDataStore(parent: SVGElement, w: number, h: number, style: ShapeStyle): SVGElement {
  const rx = w / 2;
  const ry = dataStoreRim(h);
  const body = appendNew(parent, 'path', {
    d: `M0,${ry} A${rx},${ry} 0 0 0 ${w},${ry} L${w},${h - ry} A${rx},${ry} 0 0 1 0,${h - ry} Z`,
    fill: style.fill, stroke: style.stroke, 'stroke-width': STROKE_WIDTH, 'stroke-linejoin': 'round',
  });
  appendNew(parent, 'path', {
    d: `M0,${ry} A${rx},${ry} 0 0 0 ${w},${ry} A${rx},${ry} 0 0 0 0,${ry} Z`,
    fill: 'none', stroke: style.stroke, 'stroke-width': STROKE_WIDTH,
  });
  return body;
}

export function drawGroup(parent: SVGElement, w: number, h: number, style: ShapeStyle): SVGElement {
  return appendNew(parent, 'rect', {
    x: 0, y: 0, width: w, height: h, rx: CORNER_RADIUS, ry: CORNER_RADIUS,
    fill: 'none', stroke: style.stroke, 'stroke-width': STROKE_WIDTH, 'stroke-dasharray': '6,4',
  });
}

export function drawTextAnnotation(parent: SVGElement, w: number, h: number, style: ShapeStyle): SVGElement {
  const arm = Math.min(w * 0.4, 10);
  return appendNew(parent, 'path', {
    d: `M${arm},0 L0,0 L0,${h} L${arm},${h}`,
    fill: 'none', stroke: style.stroke, 'stroke-width': STROKE_WIDTH, 'stroke-linejoin': 'round',
  });
}

/** A pasted image, whole and in its own shape however its box is drawn. */
export function drawPastedImage(parent: SVGElement, w: number, h: number, href: string): SVGElement {
  return appendNew(parent, 'image', { x: 0, y: 0, width: w, height: h, href, preserveAspectRatio: 'xMidYMid meet' });
}

/** A pool: its frame and the band its name runs up; drawn `collapsed`, BPMN's black box, the frame alone. */
export function drawParticipant(parent: SVGElement, w: number, h: number, style: ShapeStyle, collapsed = false): SVGElement {
  const rect = appendNew(parent, 'rect', {
    x: 0, y: 0, width: w, height: h, rx: 4, ry: 4, fill: style.fill, stroke: style.stroke, 'stroke-width': STROKE_WIDTH,
  });
  if (collapsed) return rect;
  const band = Math.min(PARTICIPANT_BAND, w);
  appendNew(parent, 'line', { x1: band, y1: 0, x2: band, y2: h, stroke: style.stroke, 'stroke-width': STROKE_WIDTH });
  return rect;
}

export function bandPath(width: number, bandHeight: number, height: number, edge: 'top' | 'bottom'): string {
  const r = CORNER_RADIUS;
  if (edge === 'top') {
    return `M0,${bandHeight} L0,${r} Q0,0 ${r},0 L${width - r},0 Q${width},0 ${width},${r} L${width},${bandHeight} Z`;
  }
  const y = height - bandHeight;
  return `M0,${y} L${width},${y} L${width},${height - r} Q${width},${height} ${width - r},${height} L${r},${height} Q0,${height} 0,${height - r} Z`;
}
