import { BPMN } from '@core/constants.ts';
import { isDataAssociationType } from '@core/element/index.ts';
import type { Element } from '@core/model/index.ts';

import { idsIn } from '@canvas/study/elements.ts';
import type { ImpliedLink } from '@canvas/study/implied.ts';
import type { Point, SceneEdge } from '@canvas/study/scene.ts';
import { EDGE_CORNER_RADIUS, type Span } from '@canvas/render/jumps.ts';
import { STROKE_WIDTH } from '@canvas/render/shapes.ts';
import { append, appendNew, create, group } from '@canvas/render/svg.ts';
import { INK } from '@canvas/view/theme.ts';

const EDGE_TYPES = new Set<string>([
  BPMN.SequenceFlow, BPMN.MessageFlow, BPMN.Association, BPMN.DataInputAssociation, BPMN.DataOutputAssociation,
]);

export function linePath(
  doc: Document, cssClass: string, type: string, waypoints: readonly Point[], stroke: string | undefined,
  { jumps = [], element, isDefault = false }: { jumps?: readonly (readonly Span[])[]; element?: Element; isDefault?: boolean } = {},
): SVGPathElement {
  return create(doc, 'path', {
    class: cssClass,
    d: roundedPathData(waypoints, EDGE_CORNER_RADIUS, jumps),
    'data-waypoints': waypoints.map((p) => `${p.x},${p.y}`).join(' '),
    fill: 'none',
    stroke: stroke ?? INK.stroke,
    'stroke-width': STROKE_WIDTH,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
    'stroke-dasharray': edgeDashArray(type),
    'marker-end': markerEndFor(type, element),
    'marker-start': markerStartFor(type, isDefault),
  });
}

/** A link the file does not hold: drawn as the flow it stands for, with no id and out of the pointer's way. */
export function drawImpliedLink(doc: Document, link: ImpliedLink): SVGGElement {
  const g = group(doc, 0, 0, { class: 'sf-implied', 'data-source': link.source.id, 'data-target': link.target.id, 'pointer-events': 'none' });
  append(g, linePath(doc, 'sf-implied-line', link.type, link.waypoints, link.stroke));
  return g;
}

/** Quarter-arc corners and semicircle jumps (per segment, from `lineJumps`) are drawn only; the waypoints stay the geometry. */
export function roundedPathData(
  waypoints: readonly Point[], radius = EDGE_CORNER_RADIUS, jumps: readonly (readonly Span[])[] = [],
): string {
  if (waypoints.length === 0) return '';
  let d = `M ${round(waypoints[0].x)} ${round(waypoints[0].y)}`;
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const from = waypoints[i];
    const to = waypoints[i + 1];
    const dir = direction(from, to);
    // A jump bumps upward on a horizontal run (rightward on a vertical one): clockwise when heading right or down.
    const sweep = dir.x < 0 || (dir.x === 0 && dir.y < 0) ? 0 : 1;
    for (const [start, end] of jumps[i] ?? []) {
      const r = (end - start) / 2;
      d += ` L ${round(from.x + dir.x * start)} ${round(from.y + dir.y * start)}`
        + ` A ${round(r)} ${round(r)} 0 0 ${sweep} ${round(from.x + dir.x * end)} ${round(from.y + dir.y * end)}`;
    }
    const next = waypoints[i + 2];
    if (!next) break;
    const r = Math.min(radius, Math.hypot(to.x - from.x, to.y - from.y) / 2, Math.hypot(next.x - to.x, next.y - to.y) / 2);
    const outDir = direction(to, next);
    const cross = dir.x * outDir.y - dir.y * outDir.x;
    if (r <= 0 || Math.abs(cross) < 1e-6) {
      d += ` L ${round(to.x)} ${round(to.y)}`;
      continue;
    }
    d += ` L ${round(to.x - dir.x * r)} ${round(to.y - dir.y * r)}`
      + ` A ${round(r)} ${round(r)} 0 0 ${cross > 0 ? 1 : 0} ${round(to.x + outDir.x * r)} ${round(to.y + outDir.y * r)}`;
  }
  if (waypoints.length === 1) return d;
  const last = waypoints[waypoints.length - 1];
  return `${d} L ${round(last.x)} ${round(last.y)}`;
}

function direction(a: Point, b: Point): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length < 1e-6 ? { x: 0, y: 0 } : { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function edgeDashArray(type: string): string | null {
  if (type === BPMN.MessageFlow) return '8,6';
  if (type === BPMN.Association || isDataAssociationType(type)) return '2,5';
  return null;
}

export function isDefaultFlow(edge: SceneEdge): boolean {
  return edge.type === BPMN.SequenceFlow && !!edge.source && idsIn(edge.source.element.default)[0] === edge.id;
}

function markerIdFor(type: string): string {
  if (type === BPMN.MessageFlow) return 'sf-arrow-message';
  if (EDGE_TYPES.has(type) && type !== BPMN.SequenceFlow) return 'sf-arrow-open';
  return 'sf-arrow-sequence';
}

/** A plain association is arrowless unless directed; everything else points somewhere. */
export function markerEndFor(type: string, element?: Element): string | null {
  if (type === BPMN.Association) {
    const dir = element?.associationDirection;
    if (dir !== 'One' && dir !== 'Both') return null;
  }
  return `url(#${markerIdFor(type)})`;
}

export function markerStartFor(type: string, isDefault = false): string | null {
  if (type === BPMN.MessageFlow) return 'url(#sf-marker-message-start)';
  return isDefault ? 'url(#sf-marker-default)' : null;
}

export function ensureArrowMarkers(defs: SVGDefsElement): void {
  if (defs.querySelector('#sf-arrow-sequence')) return;
  const doc = defs.ownerDocument;
  defs.appendChild(makeArrow(doc, 'sf-arrow-sequence', true));
  defs.appendChild(makeArrow(doc, 'sf-arrow-message', false));
  defs.appendChild(makeArrow(doc, 'sf-arrow-open', false));
  const slash = marker(doc, 'sf-marker-default', 0, 5);
  appendNew(slash, 'path', { d: 'M3,2 L7,8', fill: 'none', stroke: 'context-stroke', 'stroke-width': 1.5 });
  defs.appendChild(slash);
  // BPMN's hollow start circle is painted as an attribute: an exported SVG has no stylesheet, so a CSS variable would fill it black.
  const circle = marker(doc, 'sf-marker-message-start', 1.5, 5);
  appendNew(circle, 'circle', { cx: 5, cy: 5, r: 3, fill: INK.fill, stroke: 'context-stroke', 'stroke-width': 1 });
  defs.appendChild(circle);
}

function marker(doc: Document, id: string, refX: number, refY: number): SVGMarkerElement {
  return create(doc, 'marker', {
    id, markerWidth: 10, markerHeight: 10, refX, refY, orient: 'auto', markerUnits: 'userSpaceOnUse',
  }) as SVGMarkerElement;
}

function makeArrow(doc: Document, id: string, filled: boolean): SVGMarkerElement {
  const m = marker(doc, id, 8, 5);
  appendNew(m, 'path', {
    d: 'M1,2 L9,5 L1,8 Z', fill: filled ? 'context-stroke' : 'none', stroke: 'context-stroke', 'stroke-width': 1, 'stroke-linejoin': 'round',
  });
  return m;
}

export interface PreviewStyle {
  dash?: string | null;
  markerEnd?: string | null;
  markerStart?: string | null;
}

/** `undefined` when `points` is not a line. */
export function previewEdge(doc: Document, points: readonly Point[], cssClass: string, style: PreviewStyle = {}): SVGPathElement | undefined {
  if (points.length < 2) return undefined;
  return create(doc, 'path', {
    class: `sf-preview-line ${cssClass}`,
    d: roundedPathData(points),
    'data-waypoints': points.map((p) => `${p.x},${p.y}`).join(' '),
    'stroke-dasharray': style.dash ?? null,
    'marker-end': style.markerEnd ?? null,
    'marker-start': style.markerStart ?? null,
  }) as SVGPathElement;
}
